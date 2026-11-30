/**
 * Per-icon lucide imports (APP-SIZE).
 *
 * Metro does not tree-shake, so `import { X } from "lucide-react-native"`
 * pulled ALL ~1,700 icons (~800 KB of Hermes bytecode) into the bundle even
 * though the app uses ~50. Every icon is now imported from its own module.
 * `lucide-react-native/icons/<file>` is resolved by metro.config.js.
 *
 * To use a new icon: add it here (file name = kebab-case module in
 * node_modules/lucide-react-native/dist/esm/icons).
 */
import type { LucideIcon } from "lucide-react-native";

import ActivityIcon from "lucide-react-native/icons/activity";
import AlertCircleIcon from "lucide-react-native/icons/circle-alert";
import AlertTriangleIcon from "lucide-react-native/icons/triangle-alert";
import BarChart3Icon from "lucide-react-native/icons/chart-column";
import BellIcon from "lucide-react-native/icons/bell";
import BellOffIcon from "lucide-react-native/icons/bell-off";
import BugIcon from "lucide-react-native/icons/bug";
import CameraIcon from "lucide-react-native/icons/camera";
import CheckIcon from "lucide-react-native/icons/check";
import CheckCircle2Icon from "lucide-react-native/icons/circle-check";
import ChevronDownIcon from "lucide-react-native/icons/chevron-down";
import ChevronLeftIcon from "lucide-react-native/icons/chevron-left";
import ChevronRightIcon from "lucide-react-native/icons/chevron-right";
import CoinsIcon from "lucide-react-native/icons/coins";
import ConstructionIcon from "lucide-react-native/icons/construction";
import CopyIcon from "lucide-react-native/icons/copy";
import FastForwardIcon from "lucide-react-native/icons/fast-forward";
import FlameIcon from "lucide-react-native/icons/flame";
import FlashlightIcon from "lucide-react-native/icons/flashlight";
import Gamepad2Icon from "lucide-react-native/icons/gamepad-2";
import GiftIcon from "lucide-react-native/icons/gift";
import HammerIcon from "lucide-react-native/icons/hammer";
import HelpCircleIcon from "lucide-react-native/icons/circle-question-mark";
import InfoIcon from "lucide-react-native/icons/info";
import LayersIcon from "lucide-react-native/icons/layers";
import LightbulbIcon from "lucide-react-native/icons/lightbulb";
import LockIcon from "lucide-react-native/icons/lock";
import MailIcon from "lucide-react-native/icons/mail";
import MedalIcon from "lucide-react-native/icons/medal";
import NetworkIcon from "lucide-react-native/icons/network";
import PaletteIcon from "lucide-react-native/icons/palette";
import QrCodeIcon from "lucide-react-native/icons/qr-code";
import RocketIcon from "lucide-react-native/icons/rocket";
import RotateCcwIcon from "lucide-react-native/icons/rotate-ccw";
import Share2Icon from "lucide-react-native/icons/share-2";
import ShieldCheckIcon from "lucide-react-native/icons/shield-check";
import SparklesIcon from "lucide-react-native/icons/sparkles";
import SplitIcon from "lucide-react-native/icons/split";
import StarIcon from "lucide-react-native/icons/star";
import TableIcon from "lucide-react-native/icons/table";
import TargetIcon from "lucide-react-native/icons/target";
import TrendingUpIcon from "lucide-react-native/icons/trending-up";
import TrophyIcon from "lucide-react-native/icons/trophy";
import UserIcon from "lucide-react-native/icons/user";
import UsersIcon from "lucide-react-native/icons/users";
import Volume2Icon from "lucide-react-native/icons/volume-2";
import VolumeXIcon from "lucide-react-native/icons/volume-x";
import XIcon from "lucide-react-native/icons/x";
import ZapIcon from "lucide-react-native/icons/zap";

export type { LucideIcon, LucideProps } from "lucide-react-native";

export const Activity = ActivityIcon as LucideIcon;
export const AlertCircle = AlertCircleIcon as LucideIcon;
export const AlertTriangle = AlertTriangleIcon as LucideIcon;
export const BarChart3 = BarChart3Icon as LucideIcon;
export const Bell = BellIcon as LucideIcon;
export const BellOff = BellOffIcon as LucideIcon;
export const Bug = BugIcon as LucideIcon;
export const Camera = CameraIcon as LucideIcon;
export const Check = CheckIcon as LucideIcon;
export const CheckCircle2 = CheckCircle2Icon as LucideIcon;
export const ChevronDown = ChevronDownIcon as LucideIcon;
export const ChevronLeft = ChevronLeftIcon as LucideIcon;
export const ChevronRight = ChevronRightIcon as LucideIcon;
export const Coins = CoinsIcon as LucideIcon;
export const Construction = ConstructionIcon as LucideIcon;
export const Copy = CopyIcon as LucideIcon;
export const FastForward = FastForwardIcon as LucideIcon;
export const Flame = FlameIcon as LucideIcon;
export const Flashlight = FlashlightIcon as LucideIcon;
export const Gamepad2 = Gamepad2Icon as LucideIcon;
export const Gift = GiftIcon as LucideIcon;
export const Hammer = HammerIcon as LucideIcon;
export const HelpCircle = HelpCircleIcon as LucideIcon;
export const Info = InfoIcon as LucideIcon;
export const Layers = LayersIcon as LucideIcon;
export const Lightbulb = LightbulbIcon as LucideIcon;
export const Lock = LockIcon as LucideIcon;
export const Mail = MailIcon as LucideIcon;
export const Medal = MedalIcon as LucideIcon;
export const Network = NetworkIcon as LucideIcon;
export const Palette = PaletteIcon as LucideIcon;
export const QrCode = QrCodeIcon as LucideIcon;
export const Rocket = RocketIcon as LucideIcon;
export const RotateCcw = RotateCcwIcon as LucideIcon;
export const Share2 = Share2Icon as LucideIcon;
export const ShieldCheck = ShieldCheckIcon as LucideIcon;
export const Sparkles = SparklesIcon as LucideIcon;
export const Split = SplitIcon as LucideIcon;
export const Star = StarIcon as LucideIcon;
export const Table = TableIcon as LucideIcon;
export const Target = TargetIcon as LucideIcon;
export const TrendingUp = TrendingUpIcon as LucideIcon;
export const Trophy = TrophyIcon as LucideIcon;
export const User = UserIcon as LucideIcon;
export const Users = UsersIcon as LucideIcon;
export const Volume2 = Volume2Icon as LucideIcon;
export const VolumeX = VolumeXIcon as LucideIcon;
export const X = XIcon as LucideIcon;
export const Zap = ZapIcon as LucideIcon;
