#ifndef AGENTDECK_LINK_H
#define AGENTDECK_LINK_H
#ifdef __cplusplus
extern "C" {
#endif
// Returns owned UTF-8 JSON. Every non-null result must be released once.
char *agentdeck_link_call(const char *input);
void agentdeck_link_free(char *output);
#ifdef __cplusplus
}
#endif
#endif
