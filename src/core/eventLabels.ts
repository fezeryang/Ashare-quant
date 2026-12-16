import type {StructuredEventType} from '../domain/types';
export const EVENT_TYPE_LABELS: Record<StructuredEventType, string> = {
  RELATED_TRANSACTION: '关联交易',
  EARNINGS: '业绩财报',
  DIVIDEND: '分红派息',
  BUYBACK: '股份回购',
  STAKE_CHANGE: '股东增减持',
  BOND_FINANCING: '再融资/发债',
  REGULATORY: '监管问询',
  GOVERNANCE: '治理决议',
  RISK: '风险提示',
  OTHER: '一般公告',
};
