/** Feedback required by shared hooks; the view supplies its toast implementation. */
export interface ToastFeedback {
  success: (message: string) => unknown;
  error: (message: string) => unknown;
}
