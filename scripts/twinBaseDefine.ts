/**
 * 晚加载分包走自己的 esbuild，不经过 vite 的 define。
 * 资源路径写成 import.meta.env.BASE_URL，这里按 TWIN_BASE_PATH 替换（默认 /twin/）。
 *
 * 所有读取 base 的地方（vite base、各插件的 define / 字符串拼接）都必须经过 resolveTwinBase()：
 * Vite 不会替我们补尾斜杠，`TWIN_BASE_PATH=/twin` 直接拼会得到 `/twintextures/…`。
 */
export function resolveTwinBase(): string {
  const raw = (process.env.TWIN_BASE_PATH ?? '/twin/').trim()
  if (!raw) return '/twin/'
  // 绝对 URL 只取 pathname；相对值按站内路径解析。
  let path = new URL(raw, 'http://twin.local').pathname
  if (!path.endsWith('/')) path += '/'
  return path
}

export const twinBaseDefine = {
  'import.meta.env.BASE_URL': JSON.stringify(resolveTwinBase()),
}
