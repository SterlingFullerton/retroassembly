# RetroAssembly's N64 stress test. Built in the image this folder's Dockerfile makes (see benchmarks/README.md)
ROMNAME := stress
BUILD_DIR = build
include $(N64_INST)/include/n64.mk
# Extra flags for tuning, e.g. make EXTRA_CFLAGS="-DSHOW_FPS -DGRID_SIZE=24"
N64_CFLAGS += $(EXTRA_CFLAGS)

all: $(ROMNAME).z64
.PHONY: all

C_FILES := $(shell find src -name '*.c')
OBJS := $(addprefix $(BUILD_DIR)/,$(C_FILES:.c=.o))

$(BUILD_DIR)/$(ROMNAME).elf: $(OBJS)

$(ROMNAME).z64: N64_ROM_TITLE = "RA STRESS TEST"

clean:
	$(RM) -r $(BUILD_DIR) *.z64
.PHONY: clean
