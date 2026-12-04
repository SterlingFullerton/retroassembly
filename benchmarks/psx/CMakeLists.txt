# RetroAssembly's PS1 stress test. Built in the image this folder's Dockerfile makes (see benchmarks/README.md); laid
# out as PSn00bSDK's own project template is
cmake_minimum_required(VERSION 3.21)

project(retroassembly-stress-psx LANGUAGES C ASM)

psn00bsdk_add_executable(stress GPREL src/main.c)

psn00bsdk_add_cd_image(
	iso
	stress
	iso.xml
	DEPENDS stress system.cnf
)
