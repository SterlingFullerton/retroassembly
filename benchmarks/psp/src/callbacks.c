// The exit callback every PSP program sets up, as in the pspsdk samples: the system's Home menu ends the program
#include <pspkernel.h>
#include "callbacks.h"

static volatile int exitRequested = 0;

int running(void) {
    return !exitRequested;
}

static int exitCallback(int arg1, int arg2, void *common) {
    exitRequested = 1;
    return 0;
}

static int callbackThread(SceSize args, void *argp) {
    int callback = sceKernelCreateCallback("Exit Callback", exitCallback, NULL);
    sceKernelRegisterExitCallback(callback);
    sceKernelSleepThreadCB();
    return 0;
}

int setupCallbacks(void) {
    int thread = sceKernelCreateThread("update_thread", callbackThread, 0x11, 0xFA0, 0, 0);
    if (thread >= 0) sceKernelStartThread(thread, 0, 0);
    return thread;
}
