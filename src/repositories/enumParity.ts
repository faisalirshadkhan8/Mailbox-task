import type * as Db from "@/generated/prisma/enums";
import type * as Domain from "@/domain/types";

type Equals<A, B> = [A] extends [B] ? ([B] extends [A] ? true : false) : false;
type Assert<T extends true> = T;

export type EnumParity = [
  Assert<Equals<Db.OrderStatus, Domain.OrderStatus>>,
  Assert<Equals<Db.MailboxStatus, Domain.MailboxStatus>>,
  Assert<Equals<Db.ActorType, Domain.ActorType>>,
  Assert<Equals<Db.Provider, Domain.ProviderName>>,
  Assert<Equals<Db.Role, Domain.Role>>,
];
