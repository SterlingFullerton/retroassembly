# RetroAssembly's GBA stress test. Built in the image this folder's Dockerfile makes (see benchmarks/README.md). After
# devkitPro's GBA template
ifeq ($(strip $(DEVKITARM)),)
$(error "Please set DEVKITARM in your environment. export DEVKITARM=<path to>devkitARM")
endif

# The cartridge header's title, 12 characters at most
GAME_TITLE := RASTRESSTEST

include $(DEVKITARM)/gba_rules

TARGET   := stress
BUILD    := build
SOURCES  := src
INCLUDES := src

ARCH    := -mthumb -mthumb-interwork
CFLAGS  := -g -Wall -O2 -mcpu=arm7tdmi -mtune=arm7tdmi $(ARCH) $(INCLUDE)
ASFLAGS := -g $(ARCH)
LDFLAGS  = -g $(ARCH) -Wl,-Map,$(notdir $*.map)

LIBS    := -lgba -lm
LIBDIRS := $(LIBGBA)

ifneq ($(BUILD),$(notdir $(CURDIR)))

export OUTPUT  := $(CURDIR)/$(TARGET)
export VPATH   := $(foreach dir,$(SOURCES),$(CURDIR)/$(dir))
export DEPSDIR := $(CURDIR)/$(BUILD)

CFILES := $(foreach dir,$(SOURCES),$(notdir $(wildcard $(dir)/*.c)))

export LD       := $(CC)
export OFILES   := $(CFILES:.c=.o)
export INCLUDE  := $(foreach dir,$(INCLUDES),-iquote $(CURDIR)/$(dir)) $(foreach dir,$(LIBDIRS),-I$(dir)/include) -I$(CURDIR)/$(BUILD)
export LIBPATHS := $(foreach dir,$(LIBDIRS),-L$(dir)/lib)

.PHONY: $(BUILD) clean

$(BUILD):
	@mkdir -p $@
	@$(MAKE) --no-print-directory -C $(BUILD) -f $(CURDIR)/Makefile

clean:
	@rm -fr $(BUILD) $(TARGET).elf $(TARGET).gba

else

$(OUTPUT).gba: $(OUTPUT).elf
$(OUTPUT).elf: $(OFILES)

-include $(DEPSDIR)/*.d

endif
