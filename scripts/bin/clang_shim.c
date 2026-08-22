#include <windows.h>
#include <process.h>
#include <stdio.h>
#include <stdlib.h>

int main(int argc, char* argv[]) {
    // Forward all arguments to gcc.exe
    char** new_argv = (char**)malloc((argc + 1) * sizeof(char*));
    new_argv[0] = "gcc";
    for (int i = 1; i < argc; i++) {
        new_argv[i] = argv[i];
    }
    new_argv[argc] = NULL;

    intptr_t ret = _spawnvp(_P_WAIT, "gcc", (const char* const*)new_argv);
    if (ret == -1) {
        // Fallback to explicit mingw path if gcc not in PATH
        ret = _spawnvp(_P_WAIT, "C:\\ProgramData\\mingw64\\mingw64\\bin\\gcc.exe", (const char* const*)new_argv);
    }
    free(new_argv);
    return (int)ret;
}
