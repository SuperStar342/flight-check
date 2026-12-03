import * as React from 'react';
export type IconName =
  | 'trend-down'
  | 'trend-up'
  | 'trend-flat'
  | 'history'
  | 'price'
  | 'plane'
  | 'takeoff'
  | 'landing'
  | 'direct'
  | 'stopover'
  | 'overnight'
  | 'clock'
  | 'calendar'
  | 'economy'
  | 'business'
  | 'first'
  | 'bag-carry'
  | 'bag-checked'
  | 'bag-overweight'
  | 'wifi'
  | 'meal'
  | 'seat-select'
  | 'favorite'
  | 'alert'
  | 'alert-off'
  | 'share'
  | 'compare'
  | 'search'
  | 'filter'
  | 'settings'
  | 'refresh'
  | 'external'
  | 'swap'
  | 'arrow-right'
  | 'chevron-down'
  | 'chevron-right'
  | 'check'
  | 'close'
  | 'warning'
  | 'source';
export declare const ICONS: Record<IconName, string>;
export interface IconProps {
    name: IconName;
    /** Pixel size, default 20. */
    size?: number;
    /** Accessible name. Omit when the icon sits beside text that says the same. */
    label?: string;
    className?: string;
}
export declare function Icon({ name, size, label, className }: IconProps): React.JSX.Element;
export interface ButtonProps extends React.ButtonHTMLAttributes<HTMLButtonElement> {
    /** Visual weight, default "secondary". */
    variant?: 'primary' | 'secondary' | 'ghost' | 'danger';
    /** 32 / 40 / 48 px, default "md". */
    size?: 'sm' | 'md' | 'lg';
    /** Leading icon. */
    icon?: IconName;
    /** Appends the external icon, for actions that leave FlightCheck. */
    external?: boolean;
}
export declare function Button({ variant, size, icon, external, className, children, type, ...rest }: ButtonProps): React.JSX.Element;
export type SourceId = 'trip' | 'google-flights' | 'ctrip' | 'fliggy' | 'qunar';
export declare const SOURCE_NAMES: Record<SourceId, string>;
export type SourceLogos = Partial<Record<SourceId, string>>;
export interface SourceLogoProviderProps {
    /** Licensed logo URLs by source. Sources left out are shown as plain text. */
    logos: SourceLogos;
    children?: React.ReactNode;
}
export declare function SourceLogoProvider({ logos, children }: SourceLogoProviderProps): React.JSX.Element;
export interface SourceTagProps {
    source: SourceId;
    /** 16 / 18 / 20 px logo, default "sm". */
    size?: 'sm' | 'md' | 'lg';
}
export declare function SourceTag({ source, size }: SourceTagProps): React.JSX.Element;
export interface TrendBadgeProps {
    /** Change against the baseline as a ratio: -0.124 is a 12.4% drop. null means no baseline yet. */
    delta: number | null;
    /** Smaller absolute changes read as flat, default 0.01. */
    threshold?: number;
}
export declare function TrendBadge({ delta, threshold }: TrendBadgeProps): React.JSX.Element;
export interface PriceCardProps {
    /** Origin IATA code. */
    from: string;
    /** Destination IATA code. */
    to: string;
    /** Departure date as shown, e.g. "12/18 周五". */
    date: string;
    price: number;
    /** ISO 4217 code, default "CNY". */
    currency?: string;
    /** Change since the previous fetch. See TrendBadge. */
    delta: number | null;
    source: SourceId;
    /** When this price was fetched. */
    fetchedAt: Date | string | number;
    /** Clock override for rendering, default Date.now(). */
    now?: number;
    /** Minutes after which the price is marked stale, default 60. */
    staleAfter?: number;
    /** Detail page. The whole card becomes a link. */
    href?: string;
}
export declare function PriceCard({ from, to, date, price, currency, delta, source, fetchedAt, now, staleAfter, href }: PriceCardProps): React.JSX.Element;
export interface FlightRowProps {
    airline: string;
    flightNo: string;
    from: string;
    to: string;
    /** Local departure time, "10:45". */
    depart: string;
    /** Local arrival time, "14:20". */
    arrive: string;
    /** Calendar days between departure and arrival, default 0. */
    dayOffset?: number;
    /** Total journey time in minutes. */
    duration: number;
    /** Number of stops, default 0. */
    stops?: number;
    price: number;
    /** ISO 4217 code, default "CNY". */
    currency?: string;
    /** Marks a price below the 30-day median. */
    belowMedian?: boolean;
    source: SourceId;
}
export declare function FlightRow({ airline, flightNo, from, to, depart, arrive, dayOffset, duration, stops, price, currency, belowMedian, source }: FlightRowProps): React.JSX.Element;
export interface FlightListProps {
    /** FlightRow elements. */
    children?: React.ReactNode;
}
export declare function FlightList({ children }: FlightListProps): React.JSX.Element;
