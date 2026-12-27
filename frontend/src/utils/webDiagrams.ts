export interface WebDiagram {
  title: string;
  image: string;
  source: string;
  author: string;
  license: string;
}

// This illustration ships with the app. No lecture text leaves the browser.
export function inlineDiagram(title: string): WebDiagram | undefined {
  if (!/\bqueues?\b.*\basynchronous\b|\basynchronous\b.*\bqueues?\b/i.test(title)) return;
  return {
    title: 'Synchronous requests and asynchronous queues', image: '/examples/queue-messaging.svg',
    source: '/examples/queue-messaging.svg', author: 'NotesGen AI', license: '',
  };
}
