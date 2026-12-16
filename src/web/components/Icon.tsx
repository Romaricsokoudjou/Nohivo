import {
  Building2, Car, Droplet, House, Languages, Laptop, LayoutGrid, Scissors, Shield, Shirt, Smartphone, Snowflake, Spool, WashingMachine, Wrench, Zap,
  Stethoscope, type LucideIcon } from "lucide-react";

const categoryIcons: Record<string, LucideIcon> = {
  bolt: Zap,
  droplet: Droplet,
  snowflake: Snowflake,
  smartphone: Smartphone,
  laptop: Laptop,
  shield: Shield,
  building: Building2,
  car: Car,
  shirt: Shirt,
  scissors: Scissors,
  home: House,
  needle: Spool,
  washer: WashingMachine,
  grid: LayoutGrid,
  languages: Languages,
  tools: Wrench,
  health: Stethoscope,
};

export const categoryIconKeys = Object.keys(categoryIcons);

export function CategoryIcon({ name, className = "h-6 w-6" }: { name: string; className?: string }) {
  const Cmp = categoryIcons[name] ?? Wrench;
  return <Cmp className={className} aria-hidden="true" />;
}
