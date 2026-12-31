/**
 * 面试直通室 — 宿主插件入口。
 *
 * 只做三件事：
 * 1. 组装领域服务（`createService`）并登记到模块级注册表，供预设作用域的
 *    Agent 工具插件复用同一实例；
 * 2. 在 `ctx.webServer` 上挂由 DSH 鉴权的业务路由，并把仅限本机/固定扩展 Origin 的
 *    窄桥接挂到 `webserver/request` 前置中间件（fiber 卸载即摘除；见下方兼容说明）；
 * 3. 暴露版本号，供健康检查与 UI 展示。
 *
 * 面试业务仍在 `service.js`；`browser-bridge.js` 只负责短效配对、单次授权与请求边界校验。
 *
 * @module dsh-plugin-interview-room/host
 */

import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';

import { createService, normalizeSettings } from './service.js';
import { Config } from './config.js';

export { Config };
import { createHandler, ROUTE_PREFIX } from './http.js';
import { createBrowserBridge, BRIDGE_PATH } from './browser-bridge.js';
import { createLlm } from './llm.js';
import { setActiveService } from './registry.js';

/** 稳定插件名。 */
export const name = 'interview-room';

/**
 * 房间内模型偏好的落盘位置：优先 profile 目录，其次系统临时目录。
 * 宿主没有可写的配置入口时，这份偏好保证切换的模型真正生效。
 */
function modelPrefsPath() {
  const env = process.env;
  const base = typeof env.DSH_PROFILE_DIR === 'string' && env.DSH_PROFILE_DIR !== ''
    ? env.DSH_PROFILE_DIR
    : typeof env.TEMP === 'string'
      ? env.TEMP
      : '.';
  return `${base}/.interview-room/model.json`;
}

/** 没有硬依赖：`webServer` 在 apply 内部用 ctx.inject 声明，缺失时插件仍能加载。 */
export const inject = [];

/**
 * 读取包版本。模块首次加载时执行：切换安装方式或原地升级后，如果进程仍缓存着
 * 旧模块，VERSION 会继续保留旧值，从而让启动指纹发现「代码已更新但尚未重启」。
 */
function readPackageVersion() {
  try {
    const parsed = JSON.parse(readFileSync(new URL('../../package.json', import.meta.url), 'utf8'));
    return typeof parsed?.version === 'string' ? parsed.version : '';
  } catch {
    return '';
  }
}

/** 插件版本：以 package.json 为唯一来源，避免两处手写版本号漂移。 */
export const VERSION = readPackageVersion();

/**
 * 落一次启动指纹：记录当前进程实际加载的版本与模块时间戳。
 *
 * Node 会缓存 ESM 模块，改完代码只关插件而不退出进程时，跑的可能还是旧模块。
 * 这份文件让「到底在跑哪份代码」可被外部直接确认，不用再猜。
 *
 * @param {string} diskVersion - 磁盘 package.json 的版本。
 */
function writeBootStamp(diskVersion) {
  try {
    const file = `${modelPrefsPath().replace(/model\.json$/, '')}boot.json`;
    const stamp = {
      version: VERSION,
      diskVersion,
      stale: diskVersion !== '' && diskVersion !== VERSION,
      node: process.version,
      pid: process.pid,
      at: new Date().toISOString(),
    };
    mkdirSync(modelPrefsPath().replace(/model\.json$/, ''), { recursive: true });
    writeFileSync(file, `${JSON.stringify(stamp, null, 2)}\n`, 'utf8');
  } catch {
    /* 指纹写不进去不影响插件运行 */
  }
}

/**
 * 构造配置写回器：把界面里改的值落到 profile 的配置补丁层。
 *
 * 用 DSH 的 `configEditor`（它会校验、串行化写入，并重启插件让 `apply` 重新读到新值），
 * 而不是自己去改 profile 的 cordis.patch.yml——那份文件属于用户，可能还有别的插件与注释。
 * 宿主版本没有 configEditor 时返回 undefined，界面会显示“只读”。
 *
 * @param {object} ctx - 宿主插件上下文。
 * @returns {{ save: (patch: object) => Promise<object> }|undefined} 写回器。
 */
export function createSettingsStore(ctx) {
  const editor = typeof ctx?.get === 'function' ? ctx.get('configEditor') : undefined;
  const entry = ctx?.fiber?.entry;
  if (editor === undefined || entry === undefined || typeof editor.edit !== 'function') return undefined;
  return {
    async save(patch) {
      // 合同（Host Service `configEditor`）：edit(entry, change)，change 收到 (当前覆盖值, 继承值)，
      // 返回“完整原始配置”。把继承值与覆盖值一起带上，才不会在写回时丢掉别的配置项。
      let saved = null;
      await editor.edit(entry, (current, inherited) => {
        saved = { ...(inherited || {}), ...(current || {}), ...patch };
        return saved;
      });
      return saved || { ...patch };
    },
  };
}

/**
 * 安装宿主半区。
 * @param {object} ctx - 宿主插件上下文。
 * @param {object} [config] - 插件配置：referenceMaxChars（参考答案上限，默认 600）、profileChars（画像目标字数，默认 2000）。
 * @returns {void}
 */
export function apply(ctx, config = {}) {
  const settings = normalizeSettings(config);
  const logger = ctx?.logger;
  const llm = createLlm(ctx, { logger, prefsPath: modelPrefsPath() });
  const service = createService(ctx, {
    logger,
    version: VERSION,
    diskVersion: readPackageVersion(),
    settings,
    settingsStore: createSettingsStore(ctx),
    getLlm: () => llm,
  });

  setActiveService(service);
  writeBootStamp(readPackageVersion());
  // 尽力把服务挂到上下文，供预设作用域的工具插件用 ctx.get('interviewRoom') 取；
  // 不同 cordis 版本 API 略有差异，失败时由模块注册表兜底。
  try {
    if (typeof ctx.provide === 'function') ctx.provide('interviewRoom');
    ctx.interviewRoom = service;
  } catch (error) {
    logger?.debug?.(`interview-room: 无法把服务挂到上下文（将使用模块注册表）：${error?.message ?? error}`);
  }
  ctx.effect(
    () => () => {
      setActiveService(null);
      try {
        if (ctx.interviewRoom === service) ctx.interviewRoom = undefined;
      } catch {
        /* 上下文已销毁 */
      }
    },
    'interview-room: service registry',
  );

  let extensionWebServer;
  const browserBridge = createBrowserBridge({
    getService: () => service,
    getServerOrigin: () => extensionWebServer?.getOrigin?.(),
    logger,
  });
  ctx.effect(
    () => () => browserBridge.dispose(),
    'interview-room: browser bridge state',
  );

  ctx.inject(['webServer'], (webCtx) => {
    extensionWebServer = webCtx.webServer;
    webCtx.effect(
      () => {
        const routeDisposers = [];
        try {
          /*
           * DSH 0.2.2-rc.2 起，WebServer 路由改为自己声明 auth（默认 required），且
           * Connection 的 Host/Origin 来源围栏在路由 handler 之前执行：浏览器扩展
           * 的 `chrome-extension://` Origin 会被这道围栏以 403 拒绝，哪怕路由声明
           * anonymous 也到不了 handler。这里把窄桥接挂到路由查找之前的
           * `webserver/request` waterfall；它只认领精确的桥接路径，其余请求原样
           * `next()`。桥接自身仍严格校验固定扩展 Origin、回环来源、Host、无 Cookie，
           * 以及一次性配对码和短效 Bearer token（见 browser-bridge.js）。
           */
          const offBridgeRequest = webCtx.on('webserver/request', async (req, res, next) => {
            if (requestPathname(req?.url) !== BRIDGE_PATH) return next();
            await browserBridge.handleExtensionRequest(req, res);
          });
          if (typeof offBridgeRequest === 'function') routeDisposers.push(offBridgeRequest);
          routeDisposers.push(webCtx.webServer.register({
            kind: 'prefix',
            path: ROUTE_PREFIX,
            // DSH 0.2.2-rc.2+ 的默认值也是 required；显式写出，避免依赖默认策略。
            // 认证由 WebServer/Connection 完成：Cookie、Host 与 Origin 校验都在
            // 进入业务 handler 之前，handler 不再自己调用 connection.requestRejection。
            auth: 'required',
            handler: createHandler(webCtx, {
              getService: () => service,
              browserBridge,
              logger,
            }),
          }));
        } catch (error) {
          for (const dispose of routeDisposers.reverse()) {
            try { dispose?.(); } catch { /* release any route already registered */ }
          }
          throw error;
        }
        return () => {
          for (const dispose of routeDisposers.reverse()) dispose?.();
          extensionWebServer = undefined;
        };
      },
      'interview-room: /api/interview-room routes',
    );
  });

  logger?.info?.('interview-room: 面试直通室已加载');
}

/** 取请求 URL 的 pathname（桥接中间件只认领自己的精确路径）。 */
function requestPathname(rawUrl) {
  try {
    return new URL(typeof rawUrl === 'string' && rawUrl !== '' ? rawUrl : '/', 'http://dsh.internal').pathname;
  } catch {
    return undefined;
  }
}
