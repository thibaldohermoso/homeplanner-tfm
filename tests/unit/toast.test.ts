import { afterEach, describe, expect, it, vi } from "vitest";
import { scheduleToastAutoClose } from "@/lib/utils/toast";

const TOAST_SUCCESS_DURATION_MS = 2000;

describe("Toast", () => {
  afterEach(() => {
    vi.useRealTimers();
  });

  it("cierra un toast success a los 2 segundos", () => {
    vi.useFakeTimers();
    const onClose = vi.fn();
    const cleanup = scheduleToastAutoClose(onClose, TOAST_SUCCESS_DURATION_MS);

    vi.advanceTimersByTime(TOAST_SUCCESS_DURATION_MS - 1);
    expect(onClose).not.toHaveBeenCalled();

    vi.advanceTimersByTime(1);
    expect(onClose).toHaveBeenCalledOnce();
    cleanup();
  });
});
