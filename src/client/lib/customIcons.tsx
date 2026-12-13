import type { ReactNode } from 'react';
import {
  Activity,
  BarChart3,
  Clock,
  Compass,
  Database,
  Eye,
  FileText,
  Filter,
  Gamepad2,
  Globe,
  Hash,
  Layers,
  Shield,
  ShoppingCart,
  Sparkles,
  Tag,
  TrendingUp,
  User,
  Users,
  Zap,
} from 'lucide-react';
import type { CustomIconName } from '../../shared/custom-widgets';

export function renderCustomIcon(
  name: CustomIconName | undefined,
  className = 'h-3.5 w-3.5',
): ReactNode {
  switch (name) {
    case 'bar-chart':
      return <BarChart3 className={className} aria-hidden="true" />;
    case 'file-text':
      return <FileText className={className} aria-hidden="true" />;
    case 'globe':
      return <Globe className={className} aria-hidden="true" />;
    case 'gamepad':
      return <Gamepad2 className={className} aria-hidden="true" />;
    case 'sparkles':
      return <Sparkles className={className} aria-hidden="true" />;
    case 'users':
      return <Users className={className} aria-hidden="true" />;
    case 'user':
      return <User className={className} aria-hidden="true" />;
    case 'eye':
      return <Eye className={className} aria-hidden="true" />;
    case 'zap':
      return <Zap className={className} aria-hidden="true" />;
    case 'trending-up':
      return <TrendingUp className={className} aria-hidden="true" />;
    case 'clock':
      return <Clock className={className} aria-hidden="true" />;
    case 'tag':
      return <Tag className={className} aria-hidden="true" />;
    case 'shopping-cart':
      return <ShoppingCart className={className} aria-hidden="true" />;
    case 'compass':
      return <Compass className={className} aria-hidden="true" />;
    case 'activity':
      return <Activity className={className} aria-hidden="true" />;
    case 'database':
      return <Database className={className} aria-hidden="true" />;
    case 'shield':
      return <Shield className={className} aria-hidden="true" />;
    case 'filter':
      return <Filter className={className} aria-hidden="true" />;
    case 'hash':
      return <Hash className={className} aria-hidden="true" />;
    case 'layers':
    default:
      return <Layers className={className} aria-hidden="true" />;
  }
}
