const xlsx = require('xlsx');

function readExcelFile(filePath) {
    try {
        const workbook = xlsx.readFile(filePath);
        
        for (const sheetName of workbook.SheetNames) {
            console.log(`--- Sheet: ${sheetName} ---`);
            const sheet = workbook.Sheets[sheetName];
            const data = xlsx.utils.sheet_to_json(sheet, { header: 1 });
            
            // Print the first 15 rows to understand the logic
            for (let i = 0; i < Math.min(data.length, 15); i++) {
                console.log(data[i]);
            }
            console.log('\n');
        }
    } catch (error) {
        console.error(`Error reading excel file: ${error.message}`);
    }
}

const filePath = 'Danh_sach_loi (1).xlsx';
readExcelFile(filePath);
