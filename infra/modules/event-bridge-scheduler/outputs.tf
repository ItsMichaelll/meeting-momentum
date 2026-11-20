output "group_name" {
  value = aws_scheduler_schedule_group.reminders.name
}

output "role_arn" {
  description = "Role the schedules use to invoke the reminder sender."
  value       = aws_iam_role.scheduler.arn
}

output "schedule_arn_pattern" {
  description = "Matches every schedule in the reminder group."
  value       = "arn:aws:scheduler:${data.aws_region.current.name}:${data.aws_caller_identity.current.account_id}:schedule/${aws_scheduler_schedule_group.reminders.name}/*"
}
