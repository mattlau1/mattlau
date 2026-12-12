const CAPACITY_ERROR_NAMES = new Set([
  "ProvisionedThroughputExceededException",
  "ThrottlingException",
  "ThrottledException",
  "RequestLimitExceeded",
]);

export const isCapacityError = (e: any) =>
  CAPACITY_ERROR_NAMES.has(e?.name) || e?.$retryable?.throttling === true;
