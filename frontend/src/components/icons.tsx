import {
  ArrowLeft,
  ArrowRight,
  Bell,
  Bot,
  Box,
  BrainCircuit,
  Building2,
  Calendar,
  ChartColumn,
  Check,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  CircleCheck,
  CirclePlay,
  Clock,
  Cloud,
  CodeXml,
  Compass,
  Cpu,
  CreditCard,
  Database,
  Download,
  ExternalLink,
  Eye,
  EyeOff,
  FileText,
  Gauge,
  Globe,
  Headset,
  History,
  House,
  Image,
  Inbox,
  Info,
  KeyRound,
  Layers,
  LayoutDashboard,
  LifeBuoy,
  Lightbulb,
  ListFilter,
  Lock,
  LogOut,
  Mail,
  Megaphone,
  MapPin,
  Menu,
  Minus,
  Moon,
  Network,
  Package,
  Pencil,
  Phone,
  Plus,
  Receipt,
  RefreshCw,
  Repeat,
  Rocket,
  Route,
  Search,
  Server,
  Settings,
  Shield,
  ShieldCheck,
  Sparkles,
  Store,
  Sun,
  Target,
  Trash2,
  TriangleAlert,
  Truck,
  User,
  Users,
  Warehouse,
  Workflow,
  X,
  Zap,
} from 'lucide-react'
import type { LucideIcon } from 'lucide-react'

// مجموعة الأيقونات الواحدة للمنتج كله (ADR-0057، المرجع docs/design/ai-navy-direction.md «Icons»): Lucide
// (ترخيص ISC، النص في docs/brand/lucide-LICENSE.txt)، خطية، شبكة 24، سُمك 1.5 (و1.25 عند 40px)، بلون النص
// الحالي، ومتشحنة مع التطبيق (استيراد بالاسم بس فالـ bundle ما يشيلش غير المستخدم). كلها aria-hidden: النص اللي
// جنبها (أو aria-label على الزرار) هو الاسم. ممنوع أي مجموعة تانية أو emoji أو حرف unicode كأيقونة.
//
// الاستخدام: `<IconTruck />` (16px)، `<IconTruck size={24} />`، والمقاسات 16 / 20 / 24 / 40 بس.
// الأيقونات الاتجاهية (`IconForward`، `IconBack`، `IconChevronForward`، `IconChevronBack`) بتتبع اتجاه
// الصفحة: «للأمام» بتشاور لحافة النهاية (شمال في العربي) عن طريق `.icon-dir` في index.css.

export type IconSize = 16 | 20 | 24 | 40

export interface IconProps {
  size?: IconSize
  className?: string
}

const SIZE_CLASS: Record<IconSize, string> = { 16: 'icon', 20: 'icon icon-20', 24: 'icon icon-24', 40: 'icon icon-40' }

/** سُمك الخط: 1.5، و1.25 للأيقونة الكبيرة (40px) عشان ما تتقلش. `directional`: بتتعكس في RTL. */
function draw(Glyph: LucideIcon, { size = 16, className }: IconProps, directional = false) {
  const classes = [SIZE_CLASS[size], directional ? 'icon-dir' : '', className ?? ''].filter((part) => part !== '').join(' ')
  return <Glyph className={classes} size={size} strokeWidth={size >= 40 ? 1.25 : 1.5} aria-hidden="true" focusable="false" />
}

export const IconCloud = (props: IconProps) => draw(Cloud, props)
export const IconCode = (props: IconProps) => draw(CodeXml, props)
export const IconWorkflow = (props: IconProps) => draw(Workflow, props)
export const IconShieldCheck = (props: IconProps) => draw(ShieldCheck, props)
export const IconShield = (props: IconProps) => draw(Shield, props)
export const IconTruck = (props: IconProps) => draw(Truck, props)
export const IconPackage = (props: IconProps) => draw(Package, props)
export const IconBox = (props: IconProps) => draw(Box, props)
export const IconBuilding = (props: IconProps) => draw(Building2, props)
export const IconUsers = (props: IconProps) => draw(Users, props)
export const IconUser = (props: IconProps) => draw(User, props)
export const IconCalendar = (props: IconProps) => draw(Calendar, props)
export const IconReceipt = (props: IconProps) => draw(Receipt, props)
export const IconCreditCard = (props: IconProps) => draw(CreditCard, props)
export const IconCardOff = (props: IconProps) => draw(CreditCard, props)
export const IconBarChart = (props: IconProps) => draw(ChartColumn, props)
export const IconSettings = (props: IconProps) => draw(Settings, props)
export const IconSearch = (props: IconProps) => draw(Search, props)
export const IconGlobe = (props: IconProps) => draw(Globe, props)
export const IconCpu = (props: IconProps) => draw(Cpu, props)
export const IconBrainCircuit = (props: IconProps) => draw(BrainCircuit, props)
export const IconSparkles = (props: IconProps) => draw(Sparkles, props)
export const IconRocket = (props: IconProps) => draw(Rocket, props)
export const IconEye = (props: IconProps) => draw(Eye, props)
export const IconEyeOff = (props: IconProps) => draw(EyeOff, props)
export const IconLayers = (props: IconProps) => draw(Layers, props)
export const IconDashboard = (props: IconProps) => draw(LayoutDashboard, props)
export const IconChevronDown = (props: IconProps) => draw(ChevronDown, props)
export const IconChevronUp = (props: IconProps) => draw(ChevronUp, props)
export const IconChevronRight = (props: IconProps) => draw(ChevronRight, props)
export const IconChevronLeft = (props: IconProps) => draw(ChevronLeft, props)
export const IconCheck = (props: IconProps) => draw(Check, props)
export const IconX = (props: IconProps) => draw(X, props)
export const IconMinus = (props: IconProps) => draw(Minus, props)
export const IconPlus = (props: IconProps) => draw(Plus, props)
export const IconMenu = (props: IconProps) => draw(Menu, props)
export const IconSun = (props: IconProps) => draw(Sun, props)
export const IconMoon = (props: IconProps) => draw(Moon, props)
export const IconLogOut = (props: IconProps) => draw(LogOut, props)
export const IconHome = (props: IconProps) => draw(House, props)
export const IconFileText = (props: IconProps) => draw(FileText, props)
export const IconHistory = (props: IconProps) => draw(History, props)
export const IconLifeBuoy = (props: IconProps) => draw(LifeBuoy, props)
export const IconMail = (props: IconProps) => draw(Mail, props)
export const IconPhone = (props: IconProps) => draw(Phone, props)
export const IconClock = (props: IconProps) => draw(Clock, props)
export const IconLock = (props: IconProps) => draw(Lock, props)
export const IconKey = (props: IconProps) => draw(KeyRound, props)
export const IconDownload = (props: IconProps) => draw(Download, props)
export const IconExternalLink = (props: IconProps) => draw(ExternalLink, props)
export const IconAlertTriangle = (props: IconProps) => draw(TriangleAlert, props)
export const IconInfo = (props: IconProps) => draw(Info, props)
export const IconRepeat = (props: IconProps) => draw(Repeat, props)
export const IconImage = (props: IconProps) => draw(Image, props)
export const IconPlay = (props: IconProps) => draw(CirclePlay, props)
export const IconInbox = (props: IconProps) => draw(Inbox, props)
export const IconMapPin = (props: IconProps) => draw(MapPin, props)
export const IconNetwork = (props: IconProps) => draw(Network, props)
export const IconLightbulb = (props: IconProps) => draw(Lightbulb, props)
export const IconBot = (props: IconProps) => draw(Bot, props)
export const IconCompass = (props: IconProps) => draw(Compass, props)
export const IconTarget = (props: IconProps) => draw(Target, props)
export const IconZap = (props: IconProps) => draw(Zap, props)
export const IconCircleCheck = (props: IconProps) => draw(CircleCheck, props)
export const IconBell = (props: IconProps) => draw(Bell, props)
export const IconMegaphone = (props: IconProps) => draw(Megaphone, props)
export const IconFilter = (props: IconProps) => draw(ListFilter, props)
export const IconPencil = (props: IconProps) => draw(Pencil, props)
export const IconTrash = (props: IconProps) => draw(Trash2, props)
export const IconRefresh = (props: IconProps) => draw(RefreshCw, props)
export const IconHeadset = (props: IconProps) => draw(Headset, props)
export const IconWarehouse = (props: IconProps) => draw(Warehouse, props)
export const IconStore = (props: IconProps) => draw(Store, props)
export const IconRoute = (props: IconProps) => draw(Route, props)
export const IconGauge = (props: IconProps) => draw(Gauge, props)
export const IconDatabase = (props: IconProps) => draw(Database, props)
export const IconServer = (props: IconProps) => draw(Server, props)

// ---------- اتجاهية: مرسومة لليمين (أو للشمال للرجوع)، وبتتعكس في RTL ----------
/** سهم «للأمام» في اتجاه القراءة: بيشاور لحافة النهاية (شمال في العربي). */
export const IconForward = (props: IconProps) => draw(ArrowRight, props, true)
/** سهم «رجوع»: بيشاور لحافة البداية (يمين في العربي). */
export const IconBack = (props: IconProps) => draw(ArrowLeft, props, true)
export const IconChevronForward = (props: IconProps) => draw(ChevronRight, props, true)
export const IconChevronBack = (props: IconProps) => draw(ChevronLeft, props, true)

// ---------- الأسماء القديمة (قبل ADR-0057): شغّالة زي ما هي، وبنفس الاتجاهات ----------
export const MenuIcon = IconMenu
export const CloseIcon = IconX
/** سهم الطي: بيشاور ناحية اليمين الفعلي (جهة القائمة في RTL). */
export const ChevronIcon = IconChevronRight
/** نفس السهم للناحية التانية (فتح القائمة المطوية). */
export const ChevronBackIcon = IconChevronLeft
export const SunIcon = IconSun
export const MoonIcon = IconMoon
export const BoxIcon = IconBox
export const LayersIcon = IconLayers
export const RepeatIcon = IconRepeat
export const BuildingIcon = IconBuilding
export const ShieldIcon = IconShieldCheck
export const ImageIcon = IconImage
export const PlayIcon = IconPlay
export const UsersIcon = IconUsers
export const UserIcon = IconUser
export const LogoutIcon = IconLogOut
export const GaugeIcon = IconDashboard
export const CheckIcon = IconCheck
export const MinusIcon = IconMinus
export const ForwardIcon = IconForward
export const ClockIcon = IconClock
export const GlobeIcon = IconGlobe
export const CardOffIcon = IconCardOff
export const SearchIcon = IconSearch
export const InboxIcon = IconInbox
