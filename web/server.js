/* Where the page gets its data from when app.py runs. The demo uses demo.js instead. */

const read = async address => {
  const reply = await fetch(address);
  if (!reply.ok) throw new Error(address);
  return reply.json();
};

const source = {
  assets: () => read("/api/assets"),
  record: asset => read(`/api/record?asset=${asset}`),
  session: (asset, day) => read(`/api/session?asset=${asset}&day=${day}`),

  /** Pass on the prices that the server sends every two seconds. The browser reconnects by itself. */
  listen(heard) {
    new EventSource("/api/live").onmessage = event => heard(JSON.parse(event.data));
  },
};
