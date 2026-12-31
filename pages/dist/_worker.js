// Front door for awitloop.pages.dev: hands every request, WebSocket upgrades
// included, to the awitloop Worker through the APP service binding.
export default {
  fetch(request, env) {
    return env.APP.fetch(request);
  },
};
