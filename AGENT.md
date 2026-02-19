# AGENT.md — AWS Budgets CLI for AI Agents

## Overview

The `awsbudgets` CLI provides access to the AWS Budgets Cost Management API. Use it to track spending, set budget limits, and manage cost alerts.

## Prerequisites

Configure AWS credentials and account ID before use:

```bash
awsbudgets config set --access-key-id <id> --secret-access-key <secret> --account-id <12-digit-id>
awsbudgets config list
```

## All Commands

### Config

```bash
awsbudgets config set --access-key-id <id> --secret-access-key <secret> --account-id <id>
awsbudgets config get accountId
awsbudgets config list
```

### Budgets

```bash
awsbudgets budgets list
awsbudgets budgets list --max-results 50
awsbudgets budgets get <budget-name>
awsbudgets budgets create --name <name> --amount <amount> --unit USD --time-unit MONTHLY
awsbudgets budgets update <budget-name> --amount <new-amount>
awsbudgets budgets delete <budget-name>
```

Budget types: COST, USAGE, RI_UTILIZATION, RI_COVERAGE, SAVINGS_PLANS_UTILIZATION, SAVINGS_PLANS_COVERAGE
Time units: DAILY, MONTHLY, QUARTERLY, ANNUALLY

### Notifications

```bash
awsbudgets notifications list <budget-name>
awsbudgets notifications create <budget-name> --type ACTUAL --threshold 80 --email alert@example.com
awsbudgets notifications create <budget-name> --type FORECASTED --threshold 100 --email cfo@example.com
awsbudgets notifications delete <budget-name> --type ACTUAL --threshold 80
```

### Subscribers

```bash
awsbudgets subscribers list <budget-name> --type ACTUAL --threshold 80
awsbudgets subscribers create <budget-name> --type ACTUAL --threshold 80 --email user@example.com
awsbudgets subscribers create <budget-name> --type ACTUAL --threshold 80 --email arn:aws:sns:... --sub-type SNS
awsbudgets subscribers delete <budget-name> --type ACTUAL --threshold 80 --email user@example.com
```

## JSON Output

Always use `--json` when parsing results:

```bash
awsbudgets budgets list --json
awsbudgets notifications list <budget-name> --json
```

## Error Handling

CLI exits with code 1 on error. Common errors:
- `Authentication failed` — Check AWS credentials
- `AWS Account ID required` — Set with `awsbudgets config set --account-id <id>`
- `Resource not found` — Budget name is case-sensitive
