import sys
import json
import os
import warnings

# Suppress warnings to keep stdout clean for JSON parsing
warnings.filterwarnings('ignore')
os.environ['YOLO_VERBOSE'] = 'False'

try:
    from ultralytics import YOLO
except ImportError:
    print(json.dumps({"error": "Ultralytics package not installed"}))
    sys.exit(1)

def predict(image_path):
    model_path = r'C:\Users\ASUS\Downloads\model\model\best.pt'
    
    if not os.path.exists(image_path):
        print(json.dumps({"error": "Image file not found"}))
        sys.exit(1)

    try:
        # Load model with logging disabled to avoid polluting stdout
        model = YOLO(model_path)
        
        # Run inference
        results = model(image_path, verbose=False)
        
        best_class = "None"
        best_conf = 0.0
        
        # Parse results
        if len(results) > 0 and len(results[0].boxes) > 0:
            boxes = results[0].boxes
            
            # Find the detection with highest confidence
            highest_conf_idx = 0
            if len(boxes) > 1:
                confs = boxes.conf.tolist()
                highest_conf_idx = confs.index(max(confs))
            
            class_id = int(boxes.cls[highest_conf_idx].item())
            best_conf = float(boxes.conf[highest_conf_idx].item())
            best_class = model.names[class_id]
            
        print(json.dumps({
            "detectedClass": best_class,
            "confidence": best_conf
        }))
        
    except Exception as e:
        print(json.dumps({"error": str(e)}))
        sys.exit(1)

if __name__ == "__main__":
    if len(sys.argv) < 2:
        print(json.dumps({"error": "No image path provided"}))
        sys.exit(1)
        
    image_path = sys.argv[1]
    predict(image_path)
