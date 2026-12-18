import { Field, ID, Int, ObjectType, registerEnumType, InputType } from '@nestjs/graphql';
import { Property } from '../properties/property.model';

export enum StayStatus {
  UPCOMING = 'UPCOMING',
  IN_PROGRESS = 'IN_PROGRESS',
  COMPLETED = 'COMPLETED',
}
registerEnumType(StayStatus, { name: 'StayStatus' });

@ObjectType()
export class Stay {
  @Field(() => ID) id!: string;
  @Field(() => Property) property!: Property;
  @Field() checkIn!: string;
  @Field() checkOut!: string;
  @Field(() => Int) nights!: number;
  @Field(() => Int) guestCount!: number;
  @Field(() => Int) nightlyRateCents!: number;
  @Field(() => Int) cleaningFeeCents!: number;
  @Field(() => Int) totalCents!: number;
  @Field(() => StayStatus) status!: StayStatus;
  @Field() guestSub!: string;
}

@ObjectType()
export class BookedRange {
  @Field() checkIn!: string;
  @Field() checkOut!: string;
}

@InputType()
export class BookStayInput {
  @Field(() => ID) propertyId!: string;
  @Field() checkIn!: string;
  @Field() checkOut!: string;
  @Field(() => Int) guestCount!: number;
}
