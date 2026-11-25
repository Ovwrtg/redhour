// Browsers slow down timers in background tabs but not in workers,
// so this keeps the alarm on time while you are in another tab.
setInterval(() => postMessage(0), 500);
