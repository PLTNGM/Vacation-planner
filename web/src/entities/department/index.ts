export {
  createDepartment,
  deleteDepartment,
  getDepartment,
  listDepartments,
  updateDepartment,
} from "./api/departmentsApi";
export {
  departmentKeys,
  useCreateDepartmentMutation,
  useDeleteDepartmentMutation,
  useDepartmentsQuery,
  useUpdateDepartmentMutation,
  type UpdateDepartmentVariables,
} from "./model/departmentQueries";
