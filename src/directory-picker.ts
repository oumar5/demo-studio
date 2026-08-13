import {spawn} from 'node:child_process';

type Command = {executable: string; args: string[]};

function commands(title: string, directory: boolean): Command[] {
  if (process.platform === 'darwin') {
    return [{
      executable: 'osascript',
      args: ['-e', `POSIX path of (choose ${directory ? 'folder' : 'file'} with prompt ${JSON.stringify(title)})`],
    }];
  }
  if (process.platform === 'win32') {
    const safeTitle = title.replaceAll("'", "''");
    return [{
      executable: 'powershell.exe',
      args: [
        '-NoProfile',
        '-STA',
        '-Command',
        directory
          ? `Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.FolderBrowserDialog; $dialog.Description = '${safeTitle}'; if ($dialog.ShowDialog() -eq 'OK') { [Console]::Write($dialog.SelectedPath) } else { exit 2 }`
          : `Add-Type -AssemblyName System.Windows.Forms; $dialog = New-Object System.Windows.Forms.OpenFileDialog; $dialog.Title = '${safeTitle}'; if ($dialog.ShowDialog() -eq 'OK') { [Console]::Write($dialog.FileName) } else { exit 2 }`,
      ],
    }];
  }
  return [
    {executable: 'zenity', args: ['--file-selection', ...(directory ? ['--directory'] : []), `--title=${title}`]},
    {executable: 'kdialog', args: [directory ? '--getexistingdirectory' : '--getopenfilename', '.', '--title', title]},
  ];
}

function run(command: Command) {
  return new Promise<{path?: string; unavailable?: boolean}>((resolveCommand) => {
    const child = spawn(command.executable, command.args, {shell: false});
    let output = '';
    child.stdout?.on('data', (chunk: Buffer) => { output += chunk.toString(); });
    child.once('error', (error: NodeJS.ErrnoException) => {
      resolveCommand({unavailable: error.code === 'ENOENT'});
    });
    child.once('exit', (code) => {
      const path = output.trim().replace(/[\\/]$/, '');
      resolveCommand(code === 0 && path ? {path} : {});
    });
  });
}

export async function chooseDirectory(title = 'Choose a Demo Studio project') {
  for (const command of commands(title, true)) {
    const result = await run(command);
    if (result.path) return result.path;
    if (!result.unavailable) return undefined;
  }
  throw new Error('No native directory picker is available. Install Zenity or KDialog, or enter the path manually.');
}

export async function chooseFile(title = 'Choose a media file') {
  for (const command of commands(title, false)) {
    const result = await run(command);
    if (result.path) return result.path;
    if (!result.unavailable) return undefined;
  }
  throw new Error('No native file picker is available. Install Zenity or KDialog.');
}
