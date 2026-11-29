export function scheduleToastAutoClose(onClose: () => void, duration: number) {
  const timer = setTimeout(onClose, duration);
  return () => clearTimeout(timer);
}
