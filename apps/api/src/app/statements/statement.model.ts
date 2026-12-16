import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';

export enum StatementStatus {
  OPEN = 'OPEN',
  CLOSED = 'CLOSED',
}
registerEnumType(StatementStatus, { name: 'StatementStatus' });

export enum StatementLineKind {
  RENT = 'RENT',
  STAY = 'STAY',
}
registerEnumType(StatementLineKind, { name: 'StatementLineKind' });

@ObjectType()
export class StatementLine {
  @Field(() => StatementLineKind) kind!: StatementLineKind;
  @Field() sourceId!: string;
  @Field() propertyId!: string;
  @Field() propertyName!: string;
  @Field(() => Int, { nullable: true }) nights!: number | null;
  @Field(() => Int) grossCents!: number;
  @Field(() => Int) feeCents!: number;
}

@ObjectType()
export class Statement {
  @Field(() => ID) id!: string;
  @Field() org!: string;
  @Field() period!: string;
  @Field(() => StatementStatus) status!: StatementStatus;
  @Field(() => Int) grossCents!: number;
  @Field(() => Int) managementFeeCents!: number;
  @Field(() => Int) netCents!: number;
  @Field(() => [StatementLine]) lines!: StatementLine[];
}
