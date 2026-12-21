import { relative } from 'node:path';
type Item = {
  type: string;
  data: {
    file?: string;
    name?: string;
    line?: number;
    skip?: boolean;
    todo?: boolean;
    details?: { type?: string };
  };
};
export default async function* evidence(events: AsyncIterable<Item>) {
  for await (const { type, data } of events) {
    if (type !== 'test:pass' && type !== 'test:fail') continue;
    if (!data.file || data.details?.type === 'suite') continue;
    yield (
      JSON.stringify({
        path: relative(process.cwd(), data.file),
        title: data.name,
        line: data.line,
        ok: type === 'test:pass' && !data.skip && !data.todo,
      }) + '\n'
    );
  }
}
