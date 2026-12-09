/**
 * 面试直通室的宿主入口再导出。
 *
 * Loader 以包名解析 `dsh-plugin-interview-room`，因此包根 `index.js` 必须是
 * ESM 入口并导出 `name` / `inject` / `apply`。
 *
 * @module dsh-plugin-interview-room
 */

export { name, inject, apply, VERSION, Config } from './src/host/plugin.js';
