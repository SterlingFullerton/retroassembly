// The picture of an emulator that draws on a thread of its own (RetroArch's PROXY_TO_PTHREAD), for sending to a friend.
// Its canvas is the thread's: this page has only a stand-in for it, and a browser asked here for what's on it may stop
// this thread until the emulator's thread answers. Firefox does, every time, and a linked console's thread answers only
// between its frames, in which it waits for the host's packets, that the page's thread, stopped, isn't sending: a
// linked game ran at a fraction of its speed for as long as a friend was sent its picture that way.
//
// So the emulator's thread hands the picture over itself. Its script is started with a few lines put before it (see
// threadPictureScript) that, while a friend is watching, take what the emulator has drawn at the end of each frame, as
// an ImageBitmap, and send it by a port this page gave the thread as it started

/** The name the port is given to a thread by */
const portKey = 'threadPicturePort'
/** What the page says back for each frame, taken or not */
const tookMessage = 'took'
/**
 * How many frames the thread has on their way to the page at most. The page's word that it took one reaches the thread
 * only between the emulator's frames, so waiting for each before the next would skip every other frame or so. A few
 * keep up with the game; more would only pile up for a page that's busy
 */
const mostOwed = 3

/**
 * Put before a threaded emulator's script, which every thread of it starts from. It does nothing on the page; on a
 * thread it waits for the port, and while the page wants the picture (it says `true`; `false` when it no longer does),
 * sends what a 3D canvas of the thread's shows after each turn of the emulator in which it drew to that canvas: taken
 * once the emulator's code has run, before the browser shows the frame and clears it. A frame is skipped while the
 * last is still being taken, or while the page hasn't yet said it took the others on their way (mostOwed): a page
 * that's busy is sent fewer frames, not a pile of them to work through
 */
export const threadPictureScript = `
if (typeof WorkerGlobalScope != "undefined" && typeof OffscreenCanvas != "undefined") {
  let port;
  let wanted = false;
  let pending = false;
  let taking = false;
  let owed = 0;
  // The framebuffer each context is drawing to: none is the canvas itself
  const drawnTo = new WeakMap();
  addEventListener("message", ({ data }) => {
    if (data && data.${portKey}) {
      port = data.${portKey};
      port.onmessage = (event) => {
        if (event.data === "${tookMessage}") {
          owed = Math.max(0, owed - 1);
          return;
        }
        wanted = event.data === true;
        owed = 0;
      };
    }
  });
  async function take(canvas) {
    pending = false;
    if (taking || !wanted || owed >= ${mostOwed}) {
      return;
    }
    taking = true;
    try {
      const frame = await createImageBitmap(canvas);
      port.postMessage(frame, [frame]);
      owed += 1;
    } catch {}
    taking = false;
  }
  for (const Context of [self.WebGL2RenderingContext, self.WebGLRenderingContext]) {
    if (!Context) {
      continue;
    }
    const { bindFramebuffer } = Context.prototype;
    Context.prototype.bindFramebuffer = function (target, framebuffer) {
      if (target !== this.READ_FRAMEBUFFER) {
        drawnTo.set(this, framebuffer);
      }
      return bindFramebuffer.call(this, target, framebuffer);
    };
    for (const name of ["drawArrays", "drawElements", "drawArraysInstanced", "drawElementsInstanced", "drawRangeElements"]) {
      const draw = Context.prototype[name];
      if (typeof draw != "function") {
        continue;
      }
      Context.prototype[name] = function (...args) {
        if (wanted && !pending && !drawnTo.get(this) && this.canvas instanceof OffscreenCanvas) {
          pending = true;
          const { canvas } = this;
          queueMicrotask(() => take(canvas));
        }
        return draw.apply(this, args);
      };
    }
  }
}
`

// The page's ends of the ports, one for each thread running, and who's told of the pictures that come by them
const ports = new Set<MessagePort>()
let listener: ((frame: ImageBitmap) => void) | undefined

/**
 * Has every thread started from `script` from now on given a port to send its picture by. For the page that runs a
 * threaded emulator, before it starts one; `script` is the address its threads are started from
 */
export function giveThreadsPicturePorts(script: string) {
  const Plain = globalThis.Worker
  globalThis.Worker = class extends Plain {
    private readonly picturePort?: MessagePort

    constructor(url: string | URL, options?: WorkerOptions) {
      super(url, options)
      if (String(url) !== script) {
        return
      }
      const { port1, port2 } = new MessageChannel()
      this.picturePort = port1
      ports.add(port1)
      port1.addEventListener('message', ({ data }) => {
        if (data instanceof ImageBitmap) {
          if (listener) {
            listener(data)
          } else {
            data.close()
          }
          port1.postMessage(tookMessage)
        }
      })
      port1.start()
      // oxlint-disable-next-line unicorn/require-post-message-target-origin -- a worker, not a window
      this.postMessage({ [portKey]: port2 }, [port2])
      if (listener) {
        port1.postMessage(true)
      }
    }

    override terminate() {
      if (this.picturePort) {
        ports.delete(this.picturePort)
        this.picturePort.close()
      }
      super.terminate()
    }
  }
}

/**
 * Has the threads hand over each frame they draw, to `onFrame`, whose it is to close, until the function returned is
 * called. One watcher at a time: a console has one friend
 */
export function watchThreadPicture(onFrame: (frame: ImageBitmap) => void) {
  listener = onFrame
  for (const port of ports) {
    port.postMessage(true)
  }
  return () => {
    if (listener !== onFrame) {
      return
    }
    listener = undefined
    for (const port of ports) {
      port.postMessage(false)
    }
  }
}
