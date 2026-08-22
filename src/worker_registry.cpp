#include "worker_registry.h"

extern "C" {
void threaded_workers_init(void);
double threaded_workers_fib(double n);
double threaded_workers_sum(double from, double to);
double threaded_workers_isPrime(double n);
double threaded_workers_countPrimes(double from, double to);
double threaded_workers_collatzSteps(double n);
double threaded_workers_gcd(double a, double b);
double threaded_workers_powerMod(double base, double exp, double mod);
double threaded_workers_mandelbrot(double cr, double ci, double maxIter);
double threaded_workers_mandelbrotRegion(
    double crMin, double crMax, double ciMin, double ciMax, double width, double height, double maxIter);
double threaded_workers_monteCarloPi(double samples, double seed);
double threaded_workers_murmurHash3Bench(double iterations, double seed);
double threaded_workers_matrixMultiplyTrace(double size, double seed);
double threaded_workers_nBodySimulation(double steps, double numBodies, double seed);
double threaded_workers_cellularAutomata1D(double rule, double width, double steps, double seed);
double threaded_workers_objectCreationBench(double count, double seed);
double threaded_workers_particleObjectInitBench(double numParticles, double steps, double seed);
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
        {
            "isPrime",
            {
                1,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_isPrime(args[0]);
                },
            },
        },
        {
            "countPrimes",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_countPrimes(args[0], args[1]);
                },
            },
        },
        {
            "collatzSteps",
            {
                1,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_collatzSteps(args[0]);
                },
            },
        },
        {
            "gcd",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_gcd(args[0], args[1]);
                },
            },
        },
        {
            "powerMod",
            {
                3,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_powerMod(args[0], args[1], args[2]);
                },
            },
        },
        {
            "mandelbrot",
            {
                3,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_mandelbrot(args[0], args[1], args[2]);
                },
            },
        },
        {
            "mandelbrotRegion",
            {
                7,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_mandelbrotRegion(
                        args[0], args[1], args[2], args[3], args[4], args[5], args[6]);
                },
            },
        },
        {
            "monteCarloPi",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_monteCarloPi(args[0], args[1]);
                },
            },
        },
        {
            "murmurHash3Bench",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_murmurHash3Bench(args[0], args[1]);
                },
            },
        },
        {
            "matrixMultiplyTrace",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_matrixMultiplyTrace(args[0], args[1]);
                },
            },
        },
        {
            "nBodySimulation",
            {
                3,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_nBodySimulation(args[0], args[1], args[2]);
                },
            },
        },
        {
            "cellularAutomata1D",
            {
                4,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_cellularAutomata1D(args[0], args[1], args[2], args[3]);
                },
            },
        },
        {
            "objectCreationBench",
            {
                2,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_objectCreationBench(args[0], args[1]);
                },
            },
        },
        {
            "particleObjectInitBench",
            {
                3,
                [](const std::vector<double>& args) {
                    threaded_workers_init();
                    return threaded_workers_particleObjectInitBench(args[0], args[1], args[2]);
                },
            },
        },
    };

    return registry;
}
