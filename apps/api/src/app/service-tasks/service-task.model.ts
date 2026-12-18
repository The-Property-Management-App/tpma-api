import { Field, ID, InputType, ObjectType, registerEnumType } from '@nestjs/graphql';
import {
  ServiceTaskPriority,
  ServiceTaskStatus,
  ServiceTaskType,
} from '@tpma-api/prisma';

registerEnumType(ServiceTaskType, { name: 'ServiceTaskType' });
registerEnumType(ServiceTaskStatus, { name: 'ServiceTaskStatus' });
registerEnumType(ServiceTaskPriority, { name: 'ServiceTaskPriority' });

@ObjectType('OrgEmployee')
export class OrgEmployeeModel {
  @Field(() => ID)
  sub!: string;

  @Field()
  name!: string;

  @Field()
  email!: string;
}

@ObjectType()
export class ServiceTask {
  @Field(() => ID)
  id!: string;

  @Field()
  org!: string;

  @Field(() => ID)
  propertyId!: string;

  @Field()
  propertyName!: string;

  @Field(() => ServiceTaskType)
  type!: ServiceTaskType;

  @Field()
  title!: string;

  @Field(() => String, { nullable: true })
  notes!: string | null;

  @Field(() => ServiceTaskPriority)
  priority!: ServiceTaskPriority;

  @Field(() => ServiceTaskStatus)
  status!: ServiceTaskStatus;

  @Field(() => String, { nullable: true })
  assignedTo!: string | null;

  @Field(() => String, { nullable: true })
  assignedToName!: string | null;

  @Field()
  createdAt!: Date;

  @Field()
  updatedAt!: Date;
}

@InputType()
export class CreateServiceTaskInput {
  @Field(() => ID)
  propertyId!: string;

  @Field(() => ServiceTaskType)
  type!: ServiceTaskType;

  @Field()
  title!: string;

  @Field(() => String, { nullable: true })
  notes?: string | null;

  @Field(() => ServiceTaskPriority, { nullable: true })
  priority?: ServiceTaskPriority;

  @Field(() => String, { nullable: true })
  assignedTo?: string | null;
}

@InputType()
export class UpdateServiceTaskInput {
  @Field(() => ID)
  id!: string;

  @Field(() => ServiceTaskStatus, { nullable: true })
  status?: ServiceTaskStatus;

  @Field(() => String, { nullable: true })
  notes?: string | null;

  @Field(() => String, { nullable: true })
  assignedTo?: string | null;
}
