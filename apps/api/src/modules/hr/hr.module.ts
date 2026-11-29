import { Module } from '@nestjs/common';
import { MembersModule } from '../members/members.module.js';
import { HrScope } from './hr-scope.js';
import { AttendanceService } from './attendance/application/attendance.service.js';
import { AttendanceRepository } from './attendance/domain/attendance.repository.js';
import { TypeOrmAttendanceRepository } from './attendance/infrastructure/typeorm-attendance.repository.js';
import { AttendanceResolver } from './attendance/presentation/graphql/attendance.resolver.js';
import { DepartmentsService } from './departments/application/departments.service.js';
import { DepartmentRepository } from './departments/domain/department.repository.js';
import { TypeOrmDepartmentRepository } from './departments/infrastructure/typeorm-department.repository.js';
import { DepartmentsResolver } from './departments/presentation/graphql/departments.resolver.js';
import { EmployeesService } from './employees/application/employees.service.js';
import { EmployeeProfileRepository } from './employees/domain/employee-profile.repository.js';
import { TypeOrmEmployeeProfileRepository } from './employees/infrastructure/typeorm-employee-profile.repository.js';
import { EmployeesResolver } from './employees/presentation/graphql/employees.resolver.js';
import { LeaveRequestsService } from './leave/application/leave-requests.service.js';
import { HolidaysService } from './leave/application/holidays.service.js';
import { HolidayRepository } from './leave/domain/holiday.repository.js';
import { TypeOrmHolidayRepository } from './leave/infrastructure/typeorm-holiday.repository.js';
import { LeaveTypesService } from './leave/application/leave-types.service.js';
import { LeaveBalanceRepository } from './leave/domain/leave-balance.repository.js';
import { LeaveRequestRepository } from './leave/domain/leave-request.repository.js';
import { LeaveTypeRepository } from './leave/domain/leave-type.repository.js';
import { TypeOrmLeaveBalanceRepository } from './leave/infrastructure/typeorm-leave-balance.repository.js';
import { TypeOrmLeaveRequestRepository } from './leave/infrastructure/typeorm-leave-request.repository.js';
import { TypeOrmLeaveTypeRepository } from './leave/infrastructure/typeorm-leave-type.repository.js';
import { LeaveResolver } from './leave/presentation/graphql/leave.resolver.js';

/** People features: departments, employee profiles, time off and attendance. */
@Module({
  imports: [MembersModule],
  providers: [
    HrScope,
    DepartmentsService,
    EmployeesService,
    LeaveTypesService,
    LeaveRequestsService,
    HolidaysService,
    { provide: HolidayRepository, useClass: TypeOrmHolidayRepository },
    DepartmentsResolver,
    EmployeesResolver,
    LeaveResolver,
    AttendanceService,
    AttendanceResolver,
    { provide: AttendanceRepository, useClass: TypeOrmAttendanceRepository },
    { provide: DepartmentRepository, useClass: TypeOrmDepartmentRepository },
    { provide: EmployeeProfileRepository, useClass: TypeOrmEmployeeProfileRepository },
    { provide: LeaveTypeRepository, useClass: TypeOrmLeaveTypeRepository },
    { provide: LeaveRequestRepository, useClass: TypeOrmLeaveRequestRepository },
    { provide: LeaveBalanceRepository, useClass: TypeOrmLeaveBalanceRepository },
  ],
})
export class HrModule {}
