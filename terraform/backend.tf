terraform {
  backend "s3" {
    bucket         = "toca-terraform-state-257123374130"
    key            = "terraform.tfstate"
    region         = "us-east-1"
    dynamodb_table = "toca-terraform-locks"
    encrypt        = true
  }
}
