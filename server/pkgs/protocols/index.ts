import YAML from "yaml";

import { AnyTls } from "./anytls";
import { Shadowsocks } from "./shadowsocks";
import { ShadowsocksR } from "./ssr";
import type { Protocol, ProtocolStatic } from "./types";
import { VLess } from "./vless";
import { VMess } from "./vmess";

export { AnyTls } from "./anytls";
export { Shadowsocks } from "./shadowsocks";
export { ShadowsocksR } from "./ssr";
export { VLess } from "./vless";
export { VMess } from "./vmess";
export type { Protocol, ProtocolStatic } from "./types";

/**
 * 所有支持的协议类。
 *
 * 顺序决定了 {@link parseUrl} / {@link findProtocol} 的匹配优先级——
 * 任何两个协议的 `testUrl` 都不应共享同一前缀，因此实际上顺序无所谓。
 */
export const Protocols = [Shadowsocks, ShadowsocksR, VMess, VLess, AnyTls] as const satisfies readonly ProtocolStatic[];

/** 找到能识别该 URL 的协议类，找不到返回 null */
export const findProtocol = (url: string): ProtocolStatic | null => {
  for (const P of Protocols) {
    if (P.testUrl(url)) return P;
  }
  return null;
};

/** 找到能识别该 clash 节点对象的协议类，找不到返回 null */
export const findProtocolByClash = (object: object): ProtocolStatic | null => {
  for (const P of Protocols) {
    if (P.testClash(object)) return P;
  }
  return null;
};

/**
 * 将分享链接解析成协议实例；URL 前缀未命中任何已知协议时返回 null。
 * `formUrl` 自身的解析错误仍会抛出。
 */
export const parseUrl = (url: string): Protocol | null => {
  const P = findProtocol(url);
  return P ? P.formUrl(url) : null;
};

/**
 * 将 clash / mihomo 节点对象解析成协议实例；未命中任何已知 `type` 时返回 null。
 * `fromClash` 自身的解析错误仍会抛出。
 */
export const parseClash = (object: unknown): Protocol | null => {
  if (!object || typeof object !== "object") return null;
  const P = findProtocolByClash(object);
  return P ? P.fromClash(object) : null;
};

const safeProtocolType = (value: unknown): string => {
  if (typeof value !== "string") return "unknown";
  const normalized = value.toLowerCase();
  return /^[a-z][a-z0-9+.-]{0,31}$/.test(normalized) ? normalized : "unknown";
};

const nodelistProtocolType = (line: string): string => {
  const separator = line.indexOf("://");
  return separator > 0 ? safeProtocolType(line.slice(0, separator)) : "unknown";
};

/** 批量协议解析结果；诊断包含无法解析的条目及原因。 */
export interface ProtocolParseResult {
  protocols: Protocol[];
  diagnostics: Set<string>;
}

/**
 * 解析 v2rayN / nodelist 风格的纯文本订阅：按行拆分，逐行 {@link parseUrl}。
 * 空行和注释行（以 `#` 开头）会被忽略；未知前缀以及解析失败的行会跳过并返回诊断，
 * 一条坏节点不应让整条订阅作废。
 */
export const fromNodelist = (content: string): ProtocolParseResult => {
  const result: ProtocolParseResult = { protocols: [], diagnostics: new Set() };
  const lines = content.split(/\r?\n/);
  for (const [index, raw] of lines.entries()) {
    const line = raw.trim();
    if (!line || line.startsWith("#")) continue;
    const protocol = nodelistProtocolType(line);
    try {
      const node = parseUrl(line);
      if (node) {
        result.protocols.push(node);
      } else {
        result.diagnostics.add(
          `Failed to parse nodelist entry: line=${index + 1}; protocol=${protocol}; reason=unknown-protocol`,
        );
      }
    } catch {
      result.diagnostics.add(
        `Failed to parse nodelist entry: line=${index + 1}; protocol=${protocol}; reason=invalid-url`,
      );
    }
  }
  return result;
};

/** {@link fromYaml} 的返回值 */
export interface ClashYamlParseResult extends ProtocolParseResult {
  /** 已成功解析的 clash `proxies` 节点 */
  protocols: Protocol[];
  /**
   * 从 `proxy-groups` 中 `type: select` 的分组归纳出的直接成员关系：
   * key 为 select 分组名称，value 为该分组 `proxies` 中的节点或子分组名称集合。
   */
  groupToProxy: Map<string, Set<string>>;
}

/**
 * 解析 clash / mihomo YAML：
 * - `proxies` 数组逐项 {@link parseClash}，得到 `protocols`；
 * - `proxy-groups` 中 `type: select` 的分组逐个展开 `proxies` 列表，
 *   得到 `groupToProxy: Map<groupName, Set<itemName>>`。
 *
 * 缺失或非数组的字段会被静默忽略；YAML 解析失败时返回空协议结果及诊断。
 * 单个节点 / 分组构造失败不会中断其他条目。
 */
export const fromYaml = (content: string): ClashYamlParseResult => {
  const result: ClashYamlParseResult = { protocols: [], diagnostics: new Set(), groupToProxy: new Map() };

  let doc: unknown;
  try {
    doc = YAML.parse(content);
  } catch {
    result.diagnostics.add("Failed to parse YAML: reason=invalid-yaml");
    return result;
  }
  if (!doc || typeof doc !== "object") return result;

  const protocols: Protocol[] = [];
  const proxies = (doc as { proxies?: unknown }).proxies;

  if (Array.isArray(proxies)) {
    for (const [index, item] of proxies.entries()) {
      const type = item && typeof item === "object" ? (item as Record<string, unknown>)["type"] : undefined;
      const protocol = safeProtocolType(type);
      try {
        const node = parseClash(item);
        if (node) {
          protocols.push(node);
        } else {
          const reason = type === undefined ? "unsupported-proxy-entry" : "unsupported-protocol-type";
          result.diagnostics.add(`Failed to parse proxy: index=${index}; protocol=${protocol}; reason=${reason}`);
        }
      } catch {
        result.diagnostics.add(`Failed to parse proxy: index=${index}; protocol=${protocol}; reason=invalid-proxy`);
      }
    }
  }

  const groupToProxy = new Map<string, Set<string>>();
  const proxyGroups = (doc as Record<string, unknown>)["proxy-groups"];
  if (Array.isArray(proxyGroups)) {
    for (const raw of proxyGroups) {
      if (!raw || typeof raw !== "object") continue;
      const g = raw as Record<string, unknown>;
      if (g["type"] !== "select") continue;
      const groupName = typeof g["name"] === "string" ? g["name"] : "";
      if (!groupName) continue;
      const items = g["proxies"];
      if (!Array.isArray(items)) continue;
      const nodeNames = items.filter((item): item is string => typeof item === "string" && item.length > 0);
      groupToProxy.set(groupName, new Set(nodeNames));
    }
  }

  result.protocols = protocols;
  result.groupToProxy = groupToProxy;
  return result;
};
