/**
 * Act reads its log level once, on import: imported first, this keeps the
 * deployments that run in this process quiet unless `LOG_LEVEL` says otherwise.
 */
process.env.LOG_LEVEL ??= "fatal";
