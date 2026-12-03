import * as React from 'react';
import { ICONS, type IconName } from './icons';

export { ICONS };
export type { IconName };

const cx = (...parts: Array<string | false | undefined>) => parts.filter(Boolean).join(' ');

const money = (value: number, currency: string) =>
  new Intl.NumberFormat('zh-CN', {
    style: 'currency', currency, currencyDisplay: 'narrowSymbol', maximumFractionDigits: 0,
  }).format(value);

export interface IconProps {
  name: IconName;
  /** Pixel size, default 20. */
  size?: number;
  /** Accessible name. Omit when the icon sits beside text that says the same. */
  label?: string;
  className?: string;
}

export function Icon({ name, size = 20, label, className }: IconProps) {
  return (
    <svg className={cx('fc-icon', className)} width={size} height={size} viewBox="0 0 24 24" fill="none"
      stroke="currentColor" strokeWidth={1.5} strokeLinecap="round" strokeLinejoin="round"
      role={label ? 'img' : undefined} aria-label={label} aria-hidden={label ? undefined : true}>
      <path d={ICONS[name]} />
    </svg>
  );
}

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

export function Button({ variant = 'secondary', size = 'md', icon, external, className, children, type = 'button', ...rest }: ButtonProps) {
  return (
    <button type={type} {...rest}
      className={cx('fc-btn', size === 'sm' ? 'caption' : 'body-strong', `fc-btn--${variant}`, `fc-btn--${size}`, className)}>
      {icon && <Icon name={icon} size={size === 'sm' ? 16 : 20} />}
      {children}
      {external && <Icon name="external" size={16} label="（离开 FlightCheck）" />}
    </button>
  );
}

export type SourceId = 'trip' | 'google-flights' | 'ctrip' | 'fliggy' | 'qunar';

export const SOURCE_NAMES: Record<SourceId, string> = {
  trip: 'Trip.com', 'google-flights': 'Google Flights', ctrip: '携程旅行', fliggy: '飞猪', qunar: '去哪儿',
};

export type SourceLogos = Partial<Record<SourceId, string>>;

const LogoContext = React.createContext<SourceLogos>({});

export interface SourceLogoProviderProps {
  /** Licensed logo URLs by source. Sources left out are shown as plain text. */
  logos: SourceLogos;
  children?: React.ReactNode;
}

export function SourceLogoProvider({ logos, children }: SourceLogoProviderProps) {
  return <LogoContext.Provider value={logos}>{children}</LogoContext.Provider>;
}

export interface SourceTagProps {
  source: SourceId;
  /** 16 / 18 / 20 px logo, default "sm". */
  size?: 'sm' | 'md' | 'lg';
}

export function SourceTag({ source, size = 'sm' }: SourceTagProps) {
  const logo = React.useContext(LogoContext)[source];
  return (
    <span className={cx('fc-source', `fc-source--${size}`, { sm: 'caption', md: 'body', lg: 'body-strong' }[size])}>
      {logo && <img className="fc-source__logo" src={logo} alt="" />}
      {SOURCE_NAMES[source]}
    </span>
  );
}

export interface TrendBadgeProps {
  /** Change against the baseline as a ratio: -0.124 is a 12.4% drop. null means no baseline yet. */
  delta: number | null;
  /** Smaller absolute changes read as flat, default 0.01. */
  threshold?: number;
}

export function TrendBadge({ delta, threshold = 0.01 }: TrendBadgeProps) {
  if (delta === null) return <span className="fc-trend fc-trend--new caption">首次抓取</span>;
  const dir = Math.abs(delta) < threshold ? 'flat' : delta < 0 ? 'down' : 'up';
  const word = { down: '下跌', up: '上涨', flat: '持平' }[dir];
  return (
    <span className={cx('fc-trend', `fc-trend--${dir}`, 'price-sm')}>
      <Icon name={`trend-${dir}`} size={16} />
      {word}{dir !== 'flat' && ` ${(Math.abs(delta) * 100).toFixed(1)}%`}
    </span>
  );
}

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

function ago(minutes: number) {
  if (minutes < 1) return '刚刚';
  if (minutes < 60) return `${minutes} 分钟前`;
  if (minutes < 1440) return `${Math.floor(minutes / 60)} 小时前`;
  return `${Math.floor(minutes / 1440)} 天前`;
}

export function PriceCard({ from, to, date, price, currency = 'CNY', delta, source, fetchedAt, now = Date.now(), staleAfter = 60, href }: PriceCardProps) {
  const at = new Date(fetchedAt);
  const minutes = Math.max(0, Math.floor((now - at.getTime()) / 60000));
  const stale = minutes >= staleAfter;
  const Root = href ? 'a' : 'div';
  return (
    <Root className="fc-card" href={href}>
      <span className="fc-card__row">
        <span className="fc-route price-md">{from}<Icon name="arrow-right" size={16} label="至" />{to}</span>
        <span className="fc-muted caption">{date}</span>
      </span>
      <span className="fc-card__row">
        <TrendBadge delta={delta} />
        <span className="price-xl">{money(price, currency)}</span>
      </span>
      <span className="fc-card__row fc-card__foot">
        <time className={cx('caption', stale ? 'fc-stale' : 'fc-muted')} dateTime={at.toISOString()} title={at.toLocaleString('zh-CN')}>
          {stale && <Icon name="warning" size={16} />}{ago(minutes)}{stale ? ' · 可能已变动' : '抓取'}
        </time>
        <SourceTag source={source} />
      </span>
    </Root>
  );
}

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

export function FlightRow({ airline, flightNo, from, to, depart, arrive, dayOffset = 0, duration, stops = 0, price, currency = 'CNY', belowMedian, source }: FlightRowProps) {
  return (
    <div className="fc-row">
      <div className="fc-row__carrier">
        <span className="body-strong">{airline}</span>
        <span className="fc-muted price-sm">{flightNo}</span>
      </div>
      <div className="fc-row__leg">
        <span className="fc-row__stop"><span className="price-md">{depart}</span><span className="fc-muted price-sm">{from}</span></span>
        <span className="fc-row__path">
          <span className="fc-muted price-sm">{Math.floor(duration / 60)}h {String(duration % 60).padStart(2, '0')}m</span>
          <span className="fc-row__line" aria-hidden="true" />
          <span className="fc-muted caption fc-row__stops">
            <Icon name={stops ? 'stopover' : 'direct'} size={16} />{stops ? `${stops} 次经停` : '直飞'}
          </span>
        </span>
        <span className="fc-row__stop"><span className="price-md">{arrive}{dayOffset > 0 && <sup className="fc-row__day">+{dayOffset}</sup>}</span><span className="fc-muted price-sm">{to}</span></span>
      </div>
      <div className="fc-row__source"><SourceTag source={source} /></div>
      <div className="fc-row__price">
        <span className="price-lg">{money(price, currency)}</span>
        {belowMedian && <span className="fc-low caption">低于 30 日中位</span>}
      </div>
    </div>
  );
}

export interface FlightListProps {
  /** FlightRow elements. */
  children?: React.ReactNode;
}

export function FlightList({ children }: FlightListProps) {
  return <div className="fc-rows">{children}</div>;
}
