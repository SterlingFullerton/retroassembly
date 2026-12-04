// The title along the top of the screen (see text.c)
#ifndef TEXT_H
#define TEXT_H
void textBuild(void);
void textDraw(void);
#ifdef SHOW_TIMING
void textBar(unsigned int length, unsigned int mark);
#endif
#endif
