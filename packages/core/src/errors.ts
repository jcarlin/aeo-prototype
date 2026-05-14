export class AeoError extends Error {
  public override readonly cause?: unknown;
  constructor(message: string, cause?: unknown) {
    super(message);
    this.name = "AeoError";
    if (cause !== undefined) this.cause = cause;
  }
}

export class CrawlError extends AeoError {
  constructor(
    message: string,
    public readonly url: string,
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = "CrawlError";
  }
}

export class AuditError extends AeoError {
  constructor(
    message: string,
    public readonly checkId: string,
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = "AuditError";
  }
}

export class GenerationError extends AeoError {
  constructor(
    message: string,
    public readonly generatorId: string,
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = "GenerationError";
  }
}

export class StateStoreError extends AeoError {
  constructor(message: string, cause?: unknown) {
    super(message, cause);
    this.name = "StateStoreError";
  }
}

export class LlmError extends AeoError {
  constructor(
    message: string,
    public readonly model: string,
    cause?: unknown,
  ) {
    super(message, cause);
    this.name = "LlmError";
  }
}

export class BudgetExceededError extends AeoError {
  constructor(
    public readonly scanId: string,
    public readonly budgetUsd: number,
    public readonly spentUsd: number,
  ) {
    super(
      `Scan ${scanId} exceeded budget of $${budgetUsd.toFixed(4)} (spent $${spentUsd.toFixed(4)})`,
    );
    this.name = "BudgetExceededError";
  }
}
