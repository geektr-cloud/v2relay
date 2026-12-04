import type { Protocol } from "@server/pkgs/protocols/types";

export type NodeExportFormat = "url" | "clash" | "v2ray";
export const nodeExportFormatLabels: Record<NodeExportFormat, string> = {
  url: "Url",
  clash: "Clash",
  v2ray: "V2Ray",
};

export const serializeNodeExport = async (protocol: Protocol, format: NodeExportFormat): Promise<string> => {
  if (format === "url") return protocol.toUrl();

  if (format === "clash") {
    const clash = protocol.toClash();
    if (clash) {
      const { stringify } = await import("yaml");
      return stringify(clash);
    }
  } else {
    const v2ray = protocol.toV2Ray();
    if (v2ray) return JSON.stringify(v2ray, null, 2);
  }

  throw new Error(`当前节点不支持 ${nodeExportFormatLabels[format]} 导出`);
};

export const copyNodeExport = async (
  protocol: Protocol,
  format: NodeExportFormat,
  writeText: (value: string) => Promise<void>,
): Promise<void> => {
  const value = await serializeNodeExport(protocol, format);
  await writeText(value);
};
