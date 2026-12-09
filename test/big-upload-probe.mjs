/**
 * 30MB 上传路径压力探针（临时脚本，验证通过后删除）。
 *
 * 用真实 handler + 桩服务模拟浏览器 POST 一个 30MB 的 JSON 请求体，
 * 观察宿主侧读取、解析、转发是否会出现长时间阻塞。
 */
import http from 'node:http';
import { createHandler } from '../src/host/http.js';

const MB = 1024 * 1024;
const bodyObj = { sessionId: 's1', name: 'big.pdf', dataBase64: 'A'.repeat(38 * MB) };
const body = Buffer.from(JSON.stringify(bodyObj), 'utf8');

const handler = createHandler(
  { get: (name) => (name === 'connection' ? { requestRejection: () => undefined } : undefined) },
  {
    getService: () => ({
      // 只回显大小，模拟服务端已收到完整请求体
      importResume: async (input) => ({ resume: { chars: String(input.dataBase64).length }, state: {} }),
    }),
    logger: { info() {}, warn() {} },
  },
);

const server = http.createServer((req, res) => handler(req, res));
await new Promise((resolve) => server.listen(0, '127.0.0.1', resolve));
const port = server.address().port;

const started = Date.now();
const status = await new Promise((resolve, reject) => {
  const req = http.request(
    { host: '127.0.0.1', port, path: '/api/interview-room/resume', method: 'POST', headers: { 'content-type': 'application/json', 'content-length': body.length } },
    (res) => {
      res.resume();
      res.on('end', () => resolve(res.statusCode));
    },
  );
  req.on('error', reject);
  req.end(body);
});

console.log(JSON.stringify({ bytes: body.length, status, ms: Date.now() - started }));
server.close();
