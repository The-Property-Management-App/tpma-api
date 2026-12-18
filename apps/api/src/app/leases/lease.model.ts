import { Field, ID, Int, ObjectType, registerEnumType } from '@nestjs/graphql';
import { Property } from '../properties/property.model';

export enum LeaseStatus {
  UPCOMING = 'UPCOMING',
  ACTIVE = 'ACTIVE',
  ENDED = 'ENDED',
}
registerEnumType(LeaseStatus, { name: 'LeaseStatus' });

@ObjectType()
export class Lease {
  @Field(() => ID) id!: string;
  @Field(() => Property) property!: Property;
  @Field() startDate!: string;
  @Field() endDate!: string;
  @Field(() => Int) rentCents!: number;
  @Field(() => Int) depositCents!: number;
  @Field(() => LeaseStatus) status!: LeaseStatus;
  @Field() residentSub!: string;
}
