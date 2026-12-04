# RetroAssembly's PSP stress test. Built in the image this folder's Dockerfile makes (see benchmarks/README.md)
TARGET = stress
OBJS = src/main.o src/audio.o src/text.o src/callbacks.o

# EXTRA adds flags for tuning, as EXTRA=-DSHOW_TIMING for a bar of how much of each frame the work takes
CFLAGS = -O2 -G0 -Wall $(EXTRA)
LIBS = -lpspgum_vfpu -lpspvfpu -lpspgu -lpspaudiolib -lpspaudio -lpsppower -lpspmath -lm

BUILD_PRX = 1
EXTRA_TARGETS = EBOOT.PBP
PSP_EBOOT_TITLE = RetroAssembly PSP Stress Test

PSPSDK = $(shell psp-config --pspsdk-path)
include $(PSPSDK)/lib/build.mak
