export type RenderQuality = "low" | "high";

/** Narrow typing for the non-standard `navigator.connection`/`deviceMemory` APIs. */
interface NavigatorConnection {
  saveData?: boolean;
  effectiveType?: string;
}
interface ExtendedNavigator extends Navigator {
  deviceMemory?: number;
  connection?: NavigatorConnection;
}

export function chooseRenderQuality(): RenderQuality {
  if (typeof navigator === "undefined") return "low";
  const device = navigator as ExtendedNavigator;
  const preference = new URLSearchParams(location.search).get("quality");
  if (preference === "high") return "high";
  if (preference === "low") return "low";
  const mobile = matchMedia("(pointer: coarse)").matches && Math.min(screen.width, screen.height) < 900;
  const limited = (device.hardwareConcurrency || 4) <= 4 || (device.deviceMemory !== undefined && device.deviceMemory <= 4);
  const slowConnection = device.connection?.saveData || /(^|-)2g$/.test(device.connection?.effectiveType || "");
  return mobile || limited || slowConnection ? "low" : "high";
}
