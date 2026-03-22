terraform {
  backend "s3" {
    bucket         = "toca-terraform-state"
    key            = "terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "toca-terraform-locks"
    encrypt        = true
  }
}
