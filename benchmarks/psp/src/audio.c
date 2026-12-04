// Sound on all four of the PSP's audio channels, each a looping arpeggio of a simple FM tone, worked out sample by
// sample on the CPU as a game mixes its music and effects. pspaudiolib gives each channel its own thread, which asks
// for 1,024 stereo samples at a time
#include <pspaudiolib.h>
#include <math.h>
#include "audio.h"

#define RATE 44100.0f
#define CHANNELS PSP_NUM_AUDIO_CHANNELS
// A quarter of a second per note
#define NOTE_LENGTH 11025
#define TWO_PI 6.2831853f

typedef struct {
    float phase, step, modPhase, modStep, left, right;
    int sample, note;
} Voice;

static const float roots[CHANNELS] = {110.0f, 164.81f, 220.0f, 329.63f};
static const int steps[8] = {0, 7, 12, 7, 3, 10, 15, 10};
static Voice voices[CHANNELS];

static void startNote(Voice *voice, int channel) {
    float frequency = roots[channel] * powf(2.0f, (float)steps[voice->note] / 12.0f);
    voice->step = frequency * TWO_PI / RATE;
    voice->modStep = frequency * 2.0f * TWO_PI / RATE;
    voice->sample = 0;
}

static void fill(int channel, short *out, unsigned int count) {
    Voice *voice = &voices[channel];
    for (unsigned int i = 0; i < count; i++) {
        if (voice->sample == NOTE_LENGTH) {
            voice->note = (voice->note + 1) & 7;
            startNote(voice, channel);
        }
        float fade = 1.0f - (float)voice->sample / NOTE_LENGTH;
        float value = sinf(voice->phase + 1.5f * fade * sinf(voice->modPhase)) * fade * fade * 6000.0f;
        voice->phase += voice->step;
        if (voice->phase > TWO_PI) voice->phase -= TWO_PI;
        voice->modPhase += voice->modStep;
        if (voice->modPhase > TWO_PI) voice->modPhase -= TWO_PI;
        voice->sample++;
        out[i * 2] = (short)(value * voice->left);
        out[i * 2 + 1] = (short)(value * voice->right);
    }
}

static void fill0(void *buffer, unsigned int count, void *data) { fill(0, buffer, count); }
static void fill1(void *buffer, unsigned int count, void *data) { fill(1, buffer, count); }
static void fill2(void *buffer, unsigned int count, void *data) { fill(2, buffer, count); }
static void fill3(void *buffer, unsigned int count, void *data) { fill(3, buffer, count); }
static const pspAudioCallback_t fills[CHANNELS] = {fill0, fill1, fill2, fill3};

void audioStart(void) {
    for (int channel = 0; channel < CHANNELS; channel++) {
        Voice *voice = &voices[channel];
        voice->note = channel * 2;
        voice->left = channel & 1 ? 0.4f : 1.0f;
        voice->right = channel & 1 ? 1.0f : 0.4f;
        startNote(voice, channel);
    }
    pspAudioInit();
    for (int channel = 0; channel < CHANNELS; channel++) {
        pspAudioSetVolume(channel, 0x4000, 0x4000);
        pspAudioSetChannelCallback(channel, fills[channel], 0);
    }
}

void audioStop(void) {
    pspAudioEndPre();
    pspAudioEnd();
}
