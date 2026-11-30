// Per-icon lucide modules (resolved by metro.config.js); see components/icons/lucide.ts
declare module "lucide-react-native/icons/*" {
  import type { LucideIcon } from "lucide-react-native";
  const Icon: LucideIcon;
  export default Icon;
}
