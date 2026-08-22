#include "worker_registry.h"

extern "C" {
void threaded_workers_init(void);
double threaded_workers_fib(double n);
double threaded_workers_sum(double from, double to);
}

const std::unordered_map<std::string, WorkerEntry>& getWorkerRegistry() {
    static const std::unordered_map<std::string, WorkerEntry> registry = {
        {
            "fib",
            {
                1,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_fib(args[0]);
                },
            },
        },
        {
            "sum",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_sum(args[0], args[1]);
                },
            },
        },
    };

    return registry;
}
