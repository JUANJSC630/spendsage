import {
  LayoutDashboard,
  BadgeDollarSign,
  Settings,
  ListCheck,
  Wallet,
  Tags,
  RefreshCw,
  BarChart3,
  PiggyBank,
  Banknote,
  Landmark,
  Stethoscope,
  FileUp,
} from "lucide-react";

export const dataGeneralSidebar = [
  {
    icon: LayoutDashboard,
    label: "Inicio",
    href: "/",
  },
  {
    icon: BadgeDollarSign,
    label: "Finanzas",
    href: "/finances",
  },
  {
    icon: Stethoscope,
    label: "Asesor",
    href: "/advisor",
  },
  {
    icon: Banknote,
    label: "Sueldo",
    href: "/salary",
  },
  {
    icon: Landmark,
    label: "Movimientos",
    href: "/movements",
  },
  {
    icon: FileUp,
    label: "Archivos",
    href: "/import",
  },
  {
    icon: RefreshCw,
    label: "Recurrentes",
    href: "/recurring",
  },
  {
    icon: BarChart3,
    label: "Reportes",
    href: "/reports",
  },
  {
    icon: PiggyBank,
    label: "Metas",
    href: "/goals",
  },
  {
    icon: ListCheck,
    label: "Lista de Pagos",
    href: "/list-payment-schedule",
  },
  {
    icon: Wallet,
    label: "Presupuestos",
    href: "/budgets",
  },
  {
    icon: Tags,
    label: "Categorías",
    href: "/categories",
  },
];

export const dataSettingsSidebar = [
  {
    icon: Settings,
    label: "Configuración",
    href: "/settings",
  },
];
