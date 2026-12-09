/**
 * 模块级服务注册表。
 *
 * 宿主插件在 `apply` 时把服务实例登记到这里；预设作用域的 Agent 工具插件
 * （`dsh-plugin-interview-room/agent`）优先从 `ctx.get('interviewRoom')` 取，
 * 取不到时回退到这里——两条路径拿到的是同一个实例，因此不存在两套逻辑。
 *
 * @module dsh-plugin-interview-room/host/registry
 */

/** @type {object|null} */
let active = null;

/**
 * 登记当前进程内生效的面试房间服务。
 * @param {object|null} service - 服务实例。
 * @returns {void}
 */
export function setActiveService(service) {
  active = service;
}

/**
 * 读取当前生效的服务实例。
 * @returns {object|null} 服务实例。
 */
export function getActiveService() {
  return active;
}
