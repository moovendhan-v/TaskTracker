# Builds the TaskFlow appliance AMI (Amazon Linux 2023) for the AWS Marketplace.
#
# Run it with the wrapper, which snapshots the repo and passes it in:
#   infra/aws/packer/build.sh
#
# Or directly, after producing a clean source tarball with `git archive`:
#   packer init infra/aws/packer
#   packer build -var "src_tarball=/path/to/taskflow-src.tar.gz" infra/aws/packer
#
# The result is a private AMI in your account. Share it with AWS Marketplace and run the
# self-service scan (see infra/aws/MARKETPLACE_LAUNCH.md), then put its id into the RegionMap
# in infra/aws/cloudformation.yaml.

packer {
  required_plugins {
    amazon = {
      source  = "github.com/hashicorp/amazon"
      version = ">= 1.3.0"
    }
  }
}

variable "region" {
  type        = string
  default     = "us-east-1"
  description = "Region to build the AMI in."
}

variable "instance_type" {
  type        = string
  default     = "t3.large"
  description = "Build instance type. The provisioner compiles the app images, so give it some CPU."
}

variable "src_tarball" {
  type        = string
  description = "Path to a clean source tarball of this repo (produced by build.sh via `git archive`)."
}

variable "ami_name_prefix" {
  type        = string
  default     = "taskflow-appliance"
  description = "Prefix for the produced AMI name; a timestamp is appended."
}

source "amazon-ebs" "taskflow" {
  region          = var.region
  instance_type   = var.instance_type
  ssh_username    = "ec2-user"
  ami_name        = "${var.ami_name_prefix}-${formatdate("YYYYMMDD-hhmmss", timestamp())}"
  ami_description = "TaskFlow self-hosted appliance (app, PostgreSQL, Redis, object storage under Docker)."

  # Latest Amazon Linux 2023 x86_64, owned by Amazon.
  source_ami_filter {
    filters = {
      name                = "al2023-ami-2023.*-x86_64"
      root-device-type    = "ebs"
      virtualization-type = "hvm"
    }
    owners      = ["amazon"]
    most_recent = true
  }

  launch_block_device_mappings {
    device_name           = "/dev/xvda"
    volume_size           = 16
    volume_type           = "gp3"
    delete_on_termination = true
  }

  # Require IMDSv2 on the build instance and bake it as the AMI default.
  imds_support = "v2.0"

  tags = {
    Name    = "taskflow-appliance"
    Project = "taskflow"
  }
}

build {
  name    = "taskflow"
  sources = ["source.amazon-ebs.taskflow"]

  # Upload the source tarball and the provisioning script.
  provisioner "file" {
    source      = var.src_tarball
    destination = "/tmp/taskflow-src.tar.gz"
  }
  provisioner "file" {
    source      = "${path.root}/provision.sh"
    destination = "/tmp/provision.sh"
  }

  # Bake the stack.
  provisioner "shell" {
    inline = [
      "chmod +x /tmp/provision.sh",
      "sudo /tmp/provision.sh",
    ]
  }
}
