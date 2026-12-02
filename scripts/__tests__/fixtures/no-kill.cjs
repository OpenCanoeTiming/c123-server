// Preload for a --down run: every real signal sent by process.kill is swallowed (signal 0 still probes),
// standing in for a process that cannot be stopped.
const kill = process.kill.bind(process)
process.kill = (pid, sig) => (sig === 0 || sig === undefined ? kill(pid, sig) : true)
