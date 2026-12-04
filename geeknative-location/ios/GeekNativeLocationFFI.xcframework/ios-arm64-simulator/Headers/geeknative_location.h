#pragma once
void *geeknative_location_new(void);
char *geeknative_location_handle(void *engine, const char *input);
char *geeknative_location_take_events(void *engine);
void geeknative_location_free(void *engine);
void geeknative_location_free_string(char *ptr);
