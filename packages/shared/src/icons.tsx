import type { LucideProps } from 'lucide-react';
import {
  Activity, AlertCircle, ArrowLeft, ArrowRight, BarChart3, Bell, Building2, Calendar,
  Check, CheckCircle2, ChevronDown, ChevronRight, Copy, CreditCard, Download, ExternalLink,
  Eye, EyeOff, FileText, Gift, Globe, Home, KeyRound, Layers, Leaf, ListChecks, Lock,
  LogOut, Mail, Menu, Minus, Moon, Package, Plus, Printer, QrCode, ReceiptText, RefreshCw,
  RotateCcw, ScanLine, Search, Send, Settings, ShieldCheck, SlidersHorizontal, Smartphone,
  Sparkles, Store, Sun, Tag, Terminal, Trash2, TrendingUp, User, Users, Wallet, Wifi,
  WifiOff, X, Zap,
} from 'lucide-react';

type IconProps = LucideProps;

const wrap = (Comp: typeof Wallet) =>
  function TaporaIcon({ size = 18, strokeWidth = 1.85, className = '', ...rest }: IconProps) {
    return <Comp size={size} strokeWidth={strokeWidth} aria-hidden="true" className={`shrink-0 ${className}`} {...rest} />;
  };

export const ReceiptIcon = wrap(ReceiptText);
export const WalletIcon = wrap(Wallet);
export const QrIcon = wrap(QrCode);
export const NfcIcon = wrap(Wifi);
export const ChartIcon = wrap(BarChart3);
export const ShieldIcon = wrap(ShieldCheck);
export const GiftIcon = wrap(Gift);
export const TagIcon = wrap(Tag);
export const ChecklistIcon = wrap(ListChecks);
export const UsersIcon = wrap(Users);
export const SparklesIcon = wrap(Sparkles);
export const LeafIcon = wrap(Leaf);
export const UserIcon = wrap(User);
export const HomeIcon = wrap(Home);
export const StoreIcon = wrap(Store);
export const BoxIcon = wrap(Package);
export const TerminalIcon = wrap(Terminal);
export const DownloadIcon = wrap(Download);
export const SearchIcon = wrap(Search);
export const SunIcon = wrap(Sun);
export const MoonIcon = wrap(Moon);
export const CopyIcon = wrap(Copy);
export const CheckIcon = wrap(Check);
export const CheckCircleIcon = wrap(CheckCircle2);
export const RefreshIcon = wrap(RefreshCw);
export const PlusIcon = wrap(Plus);
export const MinusIcon = wrap(Minus);
export const TrashIcon = wrap(Trash2);
export const ArrowRightIcon = wrap(ArrowRight);
export const ArrowLeftIcon = wrap(ArrowLeft);
export const WifiOffIcon = wrap(WifiOff);
export const SettingsIcon = wrap(Settings);
export const SendIcon = wrap(Send);
export const PrintIcon = wrap(Printer);
export const GlobeIcon = wrap(Globe);
export const CardIcon = wrap(CreditCard);
export const RefundIcon = wrap(RotateCcw);
export const ChevronDownIcon = wrap(ChevronDown);
export const ChevronRightIcon = wrap(ChevronRight);
export const LogOutIcon = wrap(LogOut);
export const ActivityIcon = wrap(Activity);
export const ExternalLinkIcon = wrap(ExternalLink);
export const EyeIcon = wrap(Eye);
export const EyeOffIcon = wrap(EyeOff);
export const LockIcon = wrap(Lock);
export const KeyIcon = wrap(KeyRound);
export const MailIcon = wrap(Mail);
export const SmartphoneIcon = wrap(Smartphone);
export const ScanIcon = wrap(ScanLine);
export const MenuIcon = wrap(Menu);
export const XIcon = wrap(X);
export const FilterIcon = wrap(SlidersHorizontal);
export const CalendarIcon = wrap(Calendar);
export const TrendingUpIcon = wrap(TrendingUp);
export const ZapIcon = wrap(Zap);
export const AlertCircleIcon = wrap(AlertCircle);
export const LayersIcon = wrap(Layers);
export const FileTextIcon = wrap(FileText);
export const BuildingIcon = wrap(Building2);
export const BellIcon = wrap(Bell);
