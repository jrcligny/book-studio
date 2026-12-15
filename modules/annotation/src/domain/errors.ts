export class DomainError extends Error {
  readonly status: number;
  readonly code: string;

  constructor(status: number, code: string, message: string) {
    super(message);
    this.name = new.target.name;
    this.status = status;
    this.code = code;
  }
}

export class InvalidState extends DomainError {
  constructor(message: string) {
    super(409, 'invalid_state', message);
  }
}

export class NotFound extends DomainError {
  constructor(message: string) {
    super(404, 'not_found', message);
  }
}

export class Conflict extends DomainError {
  constructor(message: string) {
    super(409, 'conflict', message);
  }
}

export class Forbidden extends DomainError {
  constructor(message: string) {
    super(403, 'forbidden', message);
  }
}

export class Unauthorized extends DomainError {
  constructor(message: string) {
    super(401, 'unauthorized', message);
  }
}

export class Validation extends DomainError {
  constructor(message: string, code = 'invalid_input') {
    super(422, code, message);
  }
}
