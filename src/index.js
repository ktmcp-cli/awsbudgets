import { Command } from 'commander';
import chalk from 'chalk';
import ora from 'ora';
import { getConfig, setConfig, isConfigured, getAllConfig } from './config.js';
import {
  listBudgets, getBudget, createBudget, deleteBudget, updateBudget,
  listNotifications, createNotification, deleteNotification,
  listSubscribers, createSubscriber, deleteSubscriber
} from './api.js';

const program = new Command();

// ============================================================
// Helpers
// ============================================================

function printSuccess(message) {
  console.log(chalk.green('✓') + ' ' + message);
}

function printError(message) {
  console.error(chalk.red('✗') + ' ' + message);
}

function printTable(data, columns) {
  if (!data || data.length === 0) {
    console.log(chalk.yellow('No results found.'));
    return;
  }

  const widths = {};
  columns.forEach(col => {
    widths[col.key] = col.label.length;
    data.forEach(row => {
      const val = String(col.format ? col.format(row[col.key], row) : (row[col.key] ?? ''));
      if (val.length > widths[col.key]) widths[col.key] = val.length;
    });
    widths[col.key] = Math.min(widths[col.key], 40);
  });

  const header = columns.map(col => col.label.padEnd(widths[col.key])).join('  ');
  console.log(chalk.bold(chalk.cyan(header)));
  console.log(chalk.dim('─'.repeat(header.length)));

  data.forEach(row => {
    const line = columns.map(col => {
      const val = String(col.format ? col.format(row[col.key], row) : (row[col.key] ?? ''));
      return val.substring(0, widths[col.key]).padEnd(widths[col.key]);
    }).join('  ');
    console.log(line);
  });

  console.log(chalk.dim(`\n${data.length} result(s)`));
}

function printJson(data) {
  console.log(JSON.stringify(data, null, 2));
}

async function withSpinner(message, fn) {
  const spinner = ora(message).start();
  try {
    const result = await fn();
    spinner.stop();
    return result;
  } catch (error) {
    spinner.stop();
    throw error;
  }
}

function requireAuth() {
  if (!isConfigured()) {
    printError('AWS credentials not configured.');
    console.log('\nRun the following to configure:');
    console.log(chalk.cyan('  awsbudgets config set --access-key-id <id> --secret-access-key <secret> --account-id <account-id>'));
    process.exit(1);
  }
}

// ============================================================
// Program metadata
// ============================================================

program
  .name('awsbudgets')
  .description(chalk.bold('AWS Budgets CLI') + ' - Cost management from your terminal')
  .version('1.0.0');

// ============================================================
// CONFIG
// ============================================================

const configCmd = program.command('config').description('Manage CLI configuration');

configCmd
  .command('set')
  .description('Set configuration values')
  .option('--access-key-id <id>', 'AWS Access Key ID')
  .option('--secret-access-key <secret>', 'AWS Secret Access Key')
  .option('--session-token <token>', 'AWS Session Token (for temporary credentials)')
  .option('--region <region>', 'AWS Region')
  .option('--account-id <id>', 'AWS Account ID (12-digit number)')
  .action((options) => {
    if (options.accessKeyId) { setConfig('accessKeyId', options.accessKeyId); printSuccess('Access Key ID set'); }
    if (options.secretAccessKey) { setConfig('secretAccessKey', options.secretAccessKey); printSuccess('Secret Access Key set'); }
    if (options.sessionToken) { setConfig('sessionToken', options.sessionToken); printSuccess('Session Token set'); }
    if (options.region) { setConfig('region', options.region); printSuccess(`Region set to ${options.region}`); }
    if (options.accountId) { setConfig('accountId', options.accountId); printSuccess(`Account ID set to ${options.accountId}`); }
    if (!options.accessKeyId && !options.secretAccessKey && !options.sessionToken && !options.region && !options.accountId) {
      printError('No options provided. Use --access-key-id, --secret-access-key, --account-id, or --region');
    }
  });

configCmd
  .command('get')
  .description('Get a configuration value')
  .argument('<key>', 'Configuration key')
  .action((key) => {
    const value = getConfig(key);
    if (value === undefined) {
      printError(`Key '${key}' not found`);
    } else {
      console.log(value);
    }
  });

configCmd
  .command('list')
  .description('List all configuration values')
  .action(() => {
    const all = getAllConfig();
    console.log(chalk.bold('\nAWS Budgets CLI Configuration\n'));
    console.log('Access Key ID:     ', all.accessKeyId ? chalk.green(all.accessKeyId) : chalk.red('not set'));
    console.log('Secret Access Key: ', all.secretAccessKey ? chalk.green('*'.repeat(8)) : chalk.red('not set'));
    console.log('Session Token:     ', all.sessionToken ? chalk.green('set') : chalk.dim('not set'));
    console.log('Region:            ', all.region ? chalk.green(all.region) : chalk.yellow('not set (default: us-east-1)'));
    console.log('Account ID:        ', all.accountId ? chalk.green(all.accountId) : chalk.red('not set'));
    console.log('');
  });

// ============================================================
// BUDGETS
// ============================================================

const budgetsCmd = program.command('budgets').description('Manage AWS budgets');

budgetsCmd
  .command('list')
  .description('List all budgets')
  .option('--account-id <id>', 'AWS Account ID (uses configured ID if not provided)')
  .option('--max-results <n>', 'Maximum results', '20')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    requireAuth();
    try {
      const budgets = await withSpinner('Fetching budgets...', () =>
        listBudgets({ accountId: options.accountId, maxResults: parseInt(options.maxResults) })
      );

      if (options.json) { printJson(budgets); return; }

      printTable(budgets, [
        { key: 'BudgetName', label: 'Name' },
        { key: 'BudgetType', label: 'Type' },
        { key: 'TimeUnit', label: 'Period' },
        { key: 'BudgetLimit', label: 'Limit', format: (v) => v ? `${v.Amount} ${v.Unit}` : 'N/A' },
        { key: 'CalculatedSpend', label: 'Actual Spend', format: (v) => v?.ActualSpend ? `${v.ActualSpend.Amount} ${v.ActualSpend.Unit}` : 'N/A' }
      ]);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

budgetsCmd
  .command('get <budget-name>')
  .description('Get details of a specific budget')
  .option('--account-id <id>', 'AWS Account ID')
  .option('--json', 'Output as JSON')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const result = await withSpinner('Fetching budget...', () =>
        getBudget({ accountId: options.accountId, budgetName })
      );
      const budget = result.Budget || result;

      if (options.json) { printJson(budget); return; }

      console.log(chalk.bold('\nBudget Details\n'));
      console.log('Name:         ', chalk.bold(budget.BudgetName));
      console.log('Type:         ', budget.BudgetType);
      console.log('Time Unit:    ', budget.TimeUnit);
      if (budget.BudgetLimit) {
        console.log('Limit:        ', chalk.cyan(`${budget.BudgetLimit.Amount} ${budget.BudgetLimit.Unit}`));
      }
      if (budget.CalculatedSpend?.ActualSpend) {
        const actual = budget.CalculatedSpend.ActualSpend;
        console.log('Actual Spend: ', chalk.yellow(`${actual.Amount} ${actual.Unit}`));
      }
      if (budget.CalculatedSpend?.ForecastedSpend) {
        const forecast = budget.CalculatedSpend.ForecastedSpend;
        console.log('Forecasted:   ', `${forecast.Amount} ${forecast.Unit}`);
      }
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

budgetsCmd
  .command('create')
  .description('Create a new budget')
  .requiredOption('--name <name>', 'Budget name')
  .requiredOption('--amount <amount>', 'Budget limit amount')
  .option('--unit <unit>', 'Currency unit', 'USD')
  .option('--type <type>', 'Budget type (COST|USAGE|RI_UTILIZATION|RI_COVERAGE|SAVINGS_PLANS_UTILIZATION|SAVINGS_PLANS_COVERAGE)', 'COST')
  .option('--time-unit <period>', 'Time period (DAILY|MONTHLY|QUARTERLY|ANNUALLY)', 'MONTHLY')
  .option('--account-id <id>', 'AWS Account ID')
  .option('--json', 'Output as JSON')
  .action(async (options) => {
    requireAuth();
    try {
      const budget = {
        BudgetName: options.name,
        BudgetLimit: { Amount: options.amount, Unit: options.unit },
        BudgetType: options.type,
        TimeUnit: options.timeUnit,
        TimePeriod: {
          Start: new Date(new Date().getFullYear(), new Date().getMonth(), 1).toISOString(),
          End: '2087-06-15T00:00:00Z'
        }
      };

      await withSpinner('Creating budget...', () =>
        createBudget({ accountId: options.accountId, budget })
      );

      if (options.json) { printJson({ BudgetName: options.name, created: true }); return; }

      printSuccess(`Budget '${options.name}' created`);
      console.log('Amount: ', `${options.amount} ${options.unit}`);
      console.log('Period: ', options.timeUnit);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

budgetsCmd
  .command('delete <budget-name>')
  .description('Delete a budget')
  .option('--account-id <id>', 'AWS Account ID')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      await withSpinner(`Deleting budget '${budgetName}'...`, () =>
        deleteBudget({ accountId: options.accountId, budgetName })
      );
      printSuccess(`Budget '${budgetName}' deleted`);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

budgetsCmd
  .command('update <budget-name>')
  .description('Update a budget limit')
  .requiredOption('--amount <amount>', 'New budget limit amount')
  .option('--unit <unit>', 'Currency unit', 'USD')
  .option('--account-id <id>', 'AWS Account ID')
  .option('--json', 'Output as JSON')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      // First get the existing budget
      const existing = await getBudget({ accountId: options.accountId, budgetName });
      const budget = existing.Budget || existing;
      budget.BudgetLimit = { Amount: options.amount, Unit: options.unit };

      await withSpinner('Updating budget...', () =>
        updateBudget({ accountId: options.accountId, budget })
      );

      if (options.json) { printJson({ BudgetName: budgetName, updated: true }); return; }

      printSuccess(`Budget '${budgetName}' updated`);
      console.log('New Limit: ', `${options.amount} ${options.unit}`);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

// ============================================================
// NOTIFICATIONS
// ============================================================

const notifCmd = program.command('notifications').description('Manage budget notifications');

notifCmd
  .command('list <budget-name>')
  .description('List notifications for a budget')
  .option('--account-id <id>', 'AWS Account ID')
  .option('--json', 'Output as JSON')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notifications = await withSpinner('Fetching notifications...', () =>
        listNotifications({ accountId: options.accountId, budgetName })
      );

      if (options.json) { printJson(notifications); return; }

      printTable(notifications, [
        { key: 'NotificationType', label: 'Type' },
        { key: 'ComparisonOperator', label: 'Operator' },
        { key: 'Threshold', label: 'Threshold', format: (v) => `${v}%` },
        { key: 'ThresholdType', label: 'Threshold Type' }
      ]);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

notifCmd
  .command('create <budget-name>')
  .description('Create a notification for a budget')
  .requiredOption('--type <type>', 'Notification type (ACTUAL|FORECASTED)')
  .requiredOption('--threshold <pct>', 'Threshold percentage (e.g. 80)')
  .requiredOption('--email <email>', 'Email address for notification')
  .option('--operator <op>', 'Comparison operator (GREATER_THAN|LESS_THAN|EQUAL_TO)', 'GREATER_THAN')
  .option('--account-id <id>', 'AWS Account ID')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notification = {
        NotificationType: options.type,
        ComparisonOperator: options.operator,
        Threshold: parseFloat(options.threshold),
        ThresholdType: 'PERCENTAGE'
      };
      const subscribers = [{ SubscriptionType: 'EMAIL', Address: options.email }];

      await withSpinner('Creating notification...', () =>
        createNotification({ accountId: options.accountId, budgetName, notification, subscribers })
      );

      printSuccess(`Notification created for budget '${budgetName}'`);
      console.log('Type:      ', options.type);
      console.log('Threshold: ', `${options.threshold}%`);
      console.log('Email:     ', options.email);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

notifCmd
  .command('delete <budget-name>')
  .description('Delete a notification')
  .requiredOption('--type <type>', 'Notification type (ACTUAL|FORECASTED)')
  .requiredOption('--threshold <pct>', 'Threshold percentage')
  .option('--operator <op>', 'Comparison operator', 'GREATER_THAN')
  .option('--account-id <id>', 'AWS Account ID')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notification = {
        NotificationType: options.type,
        ComparisonOperator: options.operator,
        Threshold: parseFloat(options.threshold),
        ThresholdType: 'PERCENTAGE'
      };

      await withSpinner('Deleting notification...', () =>
        deleteNotification({ accountId: options.accountId, budgetName, notification })
      );

      printSuccess(`Notification deleted from budget '${budgetName}'`);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

// ============================================================
// SUBSCRIBERS
// ============================================================

const subsCmd = program.command('subscribers').description('Manage notification subscribers');

subsCmd
  .command('list <budget-name>')
  .description('List subscribers for a budget notification')
  .requiredOption('--type <type>', 'Notification type (ACTUAL|FORECASTED)')
  .requiredOption('--threshold <pct>', 'Notification threshold percentage')
  .option('--operator <op>', 'Comparison operator', 'GREATER_THAN')
  .option('--account-id <id>', 'AWS Account ID')
  .option('--json', 'Output as JSON')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notification = {
        NotificationType: options.type,
        ComparisonOperator: options.operator,
        Threshold: parseFloat(options.threshold),
        ThresholdType: 'PERCENTAGE'
      };
      const subscribers = await withSpinner('Fetching subscribers...', () =>
        listSubscribers({ accountId: options.accountId, budgetName, notification })
      );

      if (options.json) { printJson(subscribers); return; }

      printTable(subscribers, [
        { key: 'SubscriptionType', label: 'Type' },
        { key: 'Address', label: 'Address' }
      ]);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

subsCmd
  .command('create <budget-name>')
  .description('Add a subscriber to a budget notification')
  .requiredOption('--type <type>', 'Notification type (ACTUAL|FORECASTED)')
  .requiredOption('--threshold <pct>', 'Notification threshold percentage')
  .requiredOption('--email <email>', 'Subscriber email address (or SNS ARN)')
  .option('--sub-type <type>', 'Subscription type (EMAIL|SNS)', 'EMAIL')
  .option('--operator <op>', 'Comparison operator', 'GREATER_THAN')
  .option('--account-id <id>', 'AWS Account ID')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notification = {
        NotificationType: options.type,
        ComparisonOperator: options.operator,
        Threshold: parseFloat(options.threshold),
        ThresholdType: 'PERCENTAGE'
      };
      const subscriber = { SubscriptionType: options.subType, Address: options.email };

      await withSpinner('Adding subscriber...', () =>
        createSubscriber({ accountId: options.accountId, budgetName, notification, subscriber })
      );

      printSuccess(`Subscriber added: ${options.email}`);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

subsCmd
  .command('delete <budget-name>')
  .description('Remove a subscriber from a budget notification')
  .requiredOption('--type <type>', 'Notification type (ACTUAL|FORECASTED)')
  .requiredOption('--threshold <pct>', 'Notification threshold percentage')
  .requiredOption('--email <email>', 'Subscriber email or SNS ARN to remove')
  .option('--sub-type <type>', 'Subscription type (EMAIL|SNS)', 'EMAIL')
  .option('--operator <op>', 'Comparison operator', 'GREATER_THAN')
  .option('--account-id <id>', 'AWS Account ID')
  .action(async (budgetName, options) => {
    requireAuth();
    try {
      const notification = {
        NotificationType: options.type,
        ComparisonOperator: options.operator,
        Threshold: parseFloat(options.threshold),
        ThresholdType: 'PERCENTAGE'
      };
      const subscriber = { SubscriptionType: options.subType, Address: options.email };

      await withSpinner('Removing subscriber...', () =>
        deleteSubscriber({ accountId: options.accountId, budgetName, notification, subscriber })
      );

      printSuccess(`Subscriber removed: ${options.email}`);
    } catch (error) {
      printError(error.message);
      process.exit(1);
    }
  });

// ============================================================
// Parse
// ============================================================

program.parse(process.argv);

if (process.argv.length <= 2) {
  program.help();
}
