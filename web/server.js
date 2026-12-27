/* Where the page gets its data from when app.py runs. The demo uses demo.js instead. */

const read = async address => {
  const reply = await fetch(address);
  if (!reply.ok) throw new Error(address);
  return reply.json();
};

const source = {
  record: () => read("/api/record"),
  session: day => read(`/api/session?day=${day}`),

  /** Pass on the prices that the server sends every two seconds. The browser reconnects by itself. */
  listen(heard) {
    new EventSource("/api/live").onmessage = event => heard(JSON.parse(event.data));
  },
};
