output "private_subnet_1_id" {
  value = aws_subnet.private_1.id
}

output "private_subnet_2_id" {
  value = aws_subnet.private_2.id
}

output "private_subnet_ids" {
  value = [aws_subnet.private_1.id, aws_subnet.private_2.id]
}

output "private_subnet_azs" {
  description = "Availability Zone of each subnet, in the same order as private_subnet_ids."
  value       = [aws_subnet.private_1.availability_zone, aws_subnet.private_2.availability_zone]
}
