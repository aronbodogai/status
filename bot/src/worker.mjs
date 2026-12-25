import config from '../../site.config.mjs';
import { handleQueue, handleRequest } from './handlers.mjs';

const deps = { config, fetch: (...args) => fetch(...args) };

export default {
  fetch: (request, env) => handleRequest(request, env, deps),
  queue: (batch, env) => handleQueue(batch, env, deps),
};
