import pandas as pd
import json
import sys

def read_excel_file(file_path):
    try:
        # Read the excel file
        df = pd.read_excel(file_path, sheet_name=None)
        
        # We will print out the first few rows of each sheet to understand the structure
        for sheet_name, data in df.items():
            print(f"--- Sheet: {sheet_name} ---")
            print(data.head(10).to_string())
            print("\n")
            
    except Exception as e:
        print(f"Error reading excel file: {e}")

if __name__ == "__main__":
    file_path = r"C:\workspaces\SuachuaContent\Danh_sach_loi (1).xlsx"
    read_excel_file(file_path)
