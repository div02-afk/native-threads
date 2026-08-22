#pragma once

#include <cstddef>
#include <functional>
#include <string>
#include <unordered_map>
#include <vector>

struct WorkerEntry {
    size_t arity;
    std::function<double(const std::vector<double>&)> call;
};

const std::unordered_map<std::string, WorkerEntry>& getWorkerRegistry();
